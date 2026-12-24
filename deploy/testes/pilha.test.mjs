import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { docker, logs } from './docker.mjs';
import { construirImagens, criarPilha, DOMINIO, lerSessao } from './pilha.mjs';

const GERAR = `deploy/lembra/scripts/gerar-segredos.sh ${DOMINIO} contato@exemplo.com`;
let p;
let saidaDoGerador;

before(async () => {
  await construirImagens();
  p = await criarPilha();
  saidaDoGerador = await p.linux(`bash ${GERAR} 2>&1`);
  await p.composto('up -d');
  await p.subirBorda();
  await p.esperarNoAr();
}, { timeout: 900_000 });

after(() => p?.apagar());

const arquivo = async (nome) =>
  Object.fromEntries((await p.linux(`cat /srv/lembra/segredos/${nome}`)).split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

describe('gerar-segredos.sh', () => {
  it('cria os arquivos só para o dono', async () => {
    const modos = await p.linux('stat -c "%a %n" /srv/lembra/segredos /srv/lembra/segredos/* /srv/lembra/config');
    assert.deepEqual(modos.split('\n').map((l) => l.split(' ')[0]), ['700', '600', '600', '600', '600']);
  });

  it('deixa o arquivo do site legível para o proxy, que roda sem privilégios', async () => {
    assert.equal(await p.linux('stat -c %a /srv/lembra/site.caddy'), '644');
  });

  it('não mostra nenhum segredo', async () => {
    for (const nome of ['api', 'worker', 'banco']) {
      for (const [chave, valor] of Object.entries(await arquivo(nome))) {
        assert.ok(!saidaDoGerador.includes(valor), `${chave} apareceu na saída`);
      }
    }
  });

  it('gera um par VAPID válido', async () => {
    const { VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY } = await arquivo('worker');
    const par = createECDH('prime256v1');
    par.setPrivateKey(Buffer.from(VAPID_PRIVATE_KEY, 'base64url'));
    assert.equal(par.getPublicKey('base64url'), VAPID_PUBLIC_KEY);
  });

  it('a API não recebe o que é só do worker ou do administrador', async () => {
    assert.deepEqual(Object.keys(await arquivo('api')).sort(), ['DATABASE_URL', 'JWT_SECRET', 'MASTER_KEY', 'VAPID_PUBLIC_KEY']);
    const ambiente = await docker('exec', p.conteiner('api'), 'env');
    assert.doesNotMatch(ambiente, /lembra_worker|postgres:\/\/postgres|VAPID_PRIVATE_KEY/);
  });

  it('recusa rodar de novo e não altera nada', async () => {
    const soma = () => p.linux('cd /srv/lembra && sha256sum segredos/* config site.caddy');
    const antes = await soma();
    await assert.rejects(p.linux(`bash ${GERAR}`), (err) => err.code === 2 && /já existe/.test(err.stderr));
    assert.equal(await soma(), antes);
  });

  for (const [nome, args] of [['domínio com barra', 'a/b.com x@y.com'], ['domínio com quebra de linha', "$'a.com\\nX=1' x@y.com"], ['e-mail sem arroba', 'a.com xy.com'], ['sem argumentos', '']]) {
    it(`recusa ${nome}`, async () => {
      await assert.rejects(p.linux(`mkdir /tmp/d && LEMBRA_DADOS=/tmp/d bash deploy/lembra/scripts/gerar-segredos.sh ${args}`), (err) => err.code === 2);
    });
  }
});

describe('pela borda', () => {
  it('cadastrar, criar um lembrete e listar funciona, com cookies seguros', async () => {
    const ana = await p.cadastrar();
    assert.ok(ana.cookies.length >= 3);
    for (const cookie of ana.cookies) assert.match(cookie, /; Secure/i);
    await p.criarLembrete(ana, 'Dentista');
    assert.deepEqual(await p.titulos(ana), ['Dentista']);
  });

  it('HTTP vai para HTTPS, e o HTTPS pede para o navegador lembrar disso', async () => {
    const res = await p.pedir('GET', '/', { seguro: false });
    assert.equal(res.status, 308);
    assert.equal(res.cabecalhos.location, `https://${DOMINIO}/`);
    const segura = await p.pedir('GET', '/');
    assert.equal(segura.cabecalhos['strict-transport-security'], 'max-age=31536000');
    assert.equal(segura.cabecalhos.server, undefined);
  });

  it('sessão e lembrete continuam depois de reiniciar tudo', async () => {
    const ana = await p.cadastrar();
    await p.criarLembrete(ana, 'Sobrevive');
    await p.composto('restart');
    await p.esperarNoAr();
    assert.deepEqual(await p.titulos(ana), ['Sobrevive']);
  });
});

describe('máquina de 1 GB', () => {
  it('os limites de memória somados cabem na memória mais a reserva em disco', async () => {
    const { services } = JSON.parse(await p.composto('config --format json'));
    const borda = JSON.parse(await docker('inspect', `${p.borda}-caddy-1`))[0].HostConfig.Memory;
    const ficam = Object.entries(services).filter(([nome]) => nome !== 'preparar');
    for (const [nome, { mem_limit: limite }] of ficam) assert.ok(Number(limite) > 0, `${nome} sem limite`);
    const total = ficam.reduce((soma, [, servico]) => soma + Number(servico.mem_limit), borda) / 2 ** 20;
    assert.ok(total <= 1200, `${total} MiB`);
  });

  it('aguenta cadastros simultâneos sem ninguém ser derrubado por falta de memória', async () => {
    const senhas = await Promise.allSettled(Array.from({ length: 8 }, () => p.cadastrar()));
    assert.ok(senhas.some((r) => r.status === 'fulfilled'));
    for (const servico of ['web', 'api', 'worker', 'postgres', 'redis']) {
      const { State, RestartCount } = JSON.parse(await docker('inspect', p.conteiner(servico)))[0];
      assert.deepEqual([servico, State.OOMKilled, RestartCount], [servico, false, 0]);
    }
    await p.composto('restart redis'); // zera o limite por IP para os próximos testes
    await p.esperarNoAr();
  });
});

describe('isolamento', () => {
  it('o lembra não publica nenhuma porta', async () => {
    const { services } = JSON.parse(await p.composto('config --format json'));
    assert.ok(Object.keys(services).length >= 6);
    for (const [nome, servico] of Object.entries(services)) assert.equal(servico.ports, undefined, nome);
  });

  const conecta = (conteiner, host, porta) =>
    docker('exec', conteiner, 'node', '-e', `const s=require('net').connect(${porta},'${host}',()=>process.exit(0));s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),3000)`);
  const ip = async (servico) =>
    docker('inspect', '-f', `{{(index .NetworkSettings.Networks "${p.projeto}_dados").IPAddress}}`, p.conteiner(servico));

  it('da rede da borda não se chega ao banco nem ao Redis, nem pelo IP', async () => {
    const vizinho = `vizinho-${p.id}`;
    await docker('run', '-d', '--name', vizinho, '--network', p.borda, 'node:22-slim', 'sleep', '600');
    try {
      await conecta(vizinho, 'lembra-web', 8080); // controle: a rede da borda funciona
      await conecta(p.conteiner('worker'), await ip('postgres'), 5432); // controle: o IP está certo
      await assert.rejects(conecta(vizinho, await ip('postgres'), 5432));
      await assert.rejects(conecta(vizinho, await ip('redis'), 6379));
    } finally {
      await docker('rm', '-f', vizinho);
    }
  });

  it('só o worker sai para a internet', async () => {
    await conecta(p.conteiner('worker'), '1.1.1.1', 443);
    await assert.rejects(conecta(p.conteiner('api'), '1.1.1.1', 443));
    await assert.rejects(docker('exec', p.conteiner('postgres'), 'timeout', '3', 'bash', '-c', '</dev/tcp/1.1.1.1/443'));
  });
});

// Por último: estes bloqueiam o IP do teste.
describe('limite e log', () => {
  it('trocar o X-Forwarded-For a cada tentativa não burla o limite por IP', async () => {
    const respostas = [];
    for (let i = 0; i < 30; i++) {
      const res = await p.pedir('POST', '/api/auth/login', {
        corpo: { email: `ninguem${i}@exemplo.com`, password: 'Senha-errada-123' },
        cabecalhos: { 'x-forwarded-for': `203.0.113.${i}`, 'x-real-ip': `203.0.113.${i}`, forwarded: `for=203.0.113.${i}` },
      });
      respostas.push(res.status);
    }
    assert.equal(respostas[0], 401);
    assert.equal(respostas.at(-1), 429);
  });

  it('nenhum log tem senha, título, cookie ou token', async () => {
    await p.composto('restart redis'); // zera o limite do teste anterior
    await p.esperarNoAr();
    const bia = await p.cadastrar();
    const login = await p.pedir('POST', '/api/auth/login', { corpo: { email: bia.email, password: bia.senha } });
    const sessao = lerSessao(login);
    await p.criarLembrete(sessao, 'Titulo-Sigiloso');
    const tudo = (await Promise.all([`${p.borda}-caddy-1`, ...['web', 'api', 'worker', 'postgres'].map(p.conteiner)].map(logs))).join('\n');
    assert.match(tudo, /\/api\/reminders/); // controle: o acesso foi registrado
    for (const segredo of [bia.senha, 'Titulo-Sigiloso', bia.access, sessao.access, sessao.csrf]) {
      assert.ok(segredo.length > 10 && !tudo.includes(segredo));
    }
  });
});
