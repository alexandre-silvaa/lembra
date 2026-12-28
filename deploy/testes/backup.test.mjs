import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import { docker } from './docker.mjs';
import { construirImagens, criarPilha, DOMINIO, lerSessao, VERSAO } from './pilha.mjs';

const SEGREDO_DA_URL = 'token-secreto-da-url';
const BACKUP = 'bash deploy/lembra/scripts/backup.sh';

/** Faz o papel do Object Storage: guarda o que chega por PUT. */
async function criarBalde() {
  const balde = { arquivos: new Map(), status: 200, pedidos: 0 };
  const servidor = http.createServer((req, res) => {
    const partes = [];
    req.on('data', (parte) => partes.push(parte));
    req.on('end', () => {
      balde.pedidos++;
      if (balde.status === 200) balde.arquivos.set(req.url, Buffer.concat(partes));
      res.writeHead(balde.status).end();
    });
  });
  // No Linux, o contêiner chega pela ponte do Docker; no Windows e no Mac, pelo próprio localhost.
  await new Promise((ok) => servidor.listen(0, process.platform === 'linux' ? '0.0.0.0' : '127.0.0.1', ok));
  balde.url = `http://host.docker.internal:${servidor.address().port}/p/${SEGREDO_DA_URL}/n/x/b/lembra/o/`;
  balde.fechar = () => new Promise((ok) => servidor.close(ok));
  return balde;
}

let p;
let balde;
let ana;
let chave; // { publica, privada }

/** Roda no Ubuntu dos testes e devolve o código e tudo o que apareceu na tela. */
async function rodar(pilha, comando, env = {}) {
  try {
    return { codigo: 0, saida: await pilha.linux(`{ ${comando}; } 2>&1`, { LEMBRA_TESTE_HTTP: '1', ...env }) };
  } catch (err) {
    return { codigo: err.code, saida: err.stdout };
  }
}
const configurar = (publica, url) =>
  p.linux('umask 077; printf "BACKUP_CHAVE_PUBLICA=%s\\nBACKUP_URL=%s\\n" "$P" "$U" > /srv/lembra/segredos/backup', { P: publica, U: url });
const arquivos = async () => (await p.linux('ls -A /srv/lembra/backups 2>/dev/null || true')).split('\n').filter(Boolean);
const finais = async () => (await arquivos()).filter((nome) => nome.endsWith('.tar.age'));
const ultimoEnvio = () => p.linux('cat /srv/lembra/backups/ultimo-envio 2>/dev/null || echo ausente');
const sql = (pilha, texto) => docker('exec', pilha.conteiner('postgres'), 'psql', '-U', 'postgres', '-d', 'lembra', '-v', 'ON_ERROR_STOP=1', '-Atc', texto);

before(async () => {
  await construirImagens();
  balde = await criarBalde();
  p = await criarPilha();
  await p.linux(`bash deploy/lembra/scripts/gerar-segredos.sh ${DOMINIO} contato@exemplo.com`);
  const primeira = await rodar(p, `bash deploy/lembra/scripts/publicar.sh ${VERSAO}`, { LEMBRA_ESTABILIDADE: '3' });
  assert.equal(primeira.codigo, 0, primeira.saida);
  await p.subirBorda();
  await p.esperarNoAr();
  ana = await p.cadastrar('ana-do-backup@exemplo.com');
  await p.criarLembrete(ana, 'Titulo-Restaurado');
  const par = await p.linux('age-keygen 2>/dev/null');
  chave = { publica: par.match(/age1[0-9a-z]+/)[0], privada: par.match(/AGE-SECRET-KEY-\S+/)[0] };
}, { timeout: 900_000 });

after(async () => {
  await p?.apagar();
  await balde?.fechar();
});

beforeEach(async () => {
  balde.status = 200;
  await p.linux('rm -rf /srv/lembra/backups');
  await configurar(chave.publica, balde.url);
});

describe('backup.sh', () => {
  it('envia um arquivo cifrado, igual ao que fica na máquina, e registra o envio', async () => {
    balde.arquivos.clear();
    const { codigo, saida } = await rodar(p, BACKUP);
    assert.equal(codigo, 0, saida);
    const [nome] = await finais();
    assert.match(nome, /^lembra-\d{8}T\d{6}Z\.tar\.age$/);
    const [[caminho, conteudo]] = [...balde.arquivos];
    assert.ok(caminho.endsWith(`/o/${nome}`));
    assert.equal(await p.linux(`stat -c %s /srv/lembra/backups/${nome}`), String(conteudo.length));
    assert.equal(conteudo.subarray(0, 21).toString(), 'age-encryption.org/v1');
    for (const texto of [ana.email, 'PGDMP', 'lembra_app']) assert.ok(!conteudo.includes(texto), texto);
    assert.match(await ultimoEnvio(), new RegExp(nome));
    assert.deepEqual((await arquivos()).sort(), [nome, 'ultimo-envio'].sort(), 'sobrou arquivo temporário');
    assert.equal(await p.linux(`stat -c %a /srv/lembra/backups/${nome}`), '600');
    assert.ok(!saida.includes(SEGREDO_DA_URL));
  });

  it('com --local, guarda sem enviar', async () => {
    balde.pedidos = 0;
    assert.equal((await rodar(p, `${BACKUP} --local`)).codigo, 0);
    assert.equal((await finais()).length, 1);
    assert.equal(balde.pedidos, 0);
    assert.equal(await ultimoEnvio(), 'ausente');
  });

  for (const [caso, estragar] of [
    ['envio recusado (URL vencida)', () => (balde.status = 403)],
    ['servidor fora do ar', () => configurar(chave.publica, `http://host.docker.internal:9/p/${SEGREDO_DA_URL}/o/`)],
  ]) {
    it(`${caso}: sai com erro, mantém o arquivo e não registra envio nem mostra a URL`, async () => {
      await estragar();
      const { codigo, saida } = await rodar(p, BACKUP);
      assert.notEqual(codigo, 0);
      assert.equal((await finais()).length, 1);
      assert.equal(await ultimoEnvio(), 'ausente');
      assert.ok(!saida.includes(SEGREDO_DA_URL), saida);
    });
  }

  for (const [caso, comando] of [
    ['disco cheio', `ulimit -f 1; ${BACKUP}`],
    ['chave pública inválida', `sed -i s/age1/age9/ /srv/lembra/segredos/backup; ${BACKUP}`],
    ['URL sem HTTPS', `LEMBRA_TESTE_HTTP= ${BACKUP}`],
  ]) {
    it(`${caso}: sai com erro e não deixa arquivo com cara de bom`, async () => {
      const { codigo, saida } = await rodar(p, comando);
      assert.notEqual(codigo, 0, saida);
      assert.deepEqual(await arquivos(), []);
      assert.ok(!saida.includes(SEGREDO_DA_URL), saida);
    });
  }

  it('banco parado: sai com erro e não deixa arquivo com cara de bom', async () => {
    await docker('stop', p.conteiner('postgres'));
    try {
      const { codigo, saida } = await rodar(p, BACKUP);
      assert.notEqual(codigo, 0, saida);
      assert.deepEqual(await arquivos(), []);
    } finally {
      await docker('start', p.conteiner('postgres'));
      await p.composto('up -d --wait postgres');
      await p.esperarNoAr();
    }
  });

  it('ficam só os 7 mais novos, e nada além dos backups é apagado', async () => {
    await p.linux('mkdir -p /srv/lembra/backups && cd /srv/lembra/backups && touch anotacao.txt && for d in 1 2 3 4 5 6 7 8 9; do touch lembra-2026010${d}T000000Z.tar.age; done');
    assert.equal((await rodar(p, `${BACKUP} --local`)).codigo, 0);
    const restantes = await finais();
    assert.equal(restantes.length, 7);
    assert.deepEqual(restantes.slice(0, 6), [4, 5, 6, 7, 8, 9].map((d) => `lembra-2026010${d}T000000Z.tar.age`));
    assert.ok((await arquivos()).includes('anotacao.txt'));
  });

  it('publicar com o backup falhando não troca nada', async () => {
    const inicio = () => docker('inspect', '-f', '{{.State.StartedAt}}', p.conteiner('api'));
    const antes = await inicio();
    await p.linux('sed -i s/age1/age9/ /srv/lembra/segredos/backup');
    const { codigo, saida } = await rodar(p, `bash deploy/lembra/scripts/publicar.sh ${VERSAO}`);
    assert.equal(codigo, 1, saida);
    assert.match(saida, /backup falhou/i);
    assert.equal(await inicio(), antes);
  });
});

describe('limpeza', () => {
  const semear = () =>
    sql(p, `
      DELETE FROM audit_log;
      INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
        SELECT id, gen_random_uuid(), 'limpeza-' || d, now() - make_interval(days => d) FROM users, unnest(ARRAY[6, 8]) d WHERE email = '${ana.email}';
      INSERT INTO audit_log (event, created_at) SELECT 'limpeza-' || d, now() - make_interval(days => d) FROM unnest(ARRAY[89, 91]) d;`);
  const sobrou = async () =>
    (await sql(p, `SELECT token_hash FROM refresh_tokens WHERE token_hash LIKE 'limpeza-%' UNION ALL SELECT 'log-' || event FROM audit_log WHERE event LIKE 'limpeza-%' ORDER BY 1`)).split('\n');
  const contas = () => sql(p, 'SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM reminders), (SELECT count(*) FROM refresh_tokens WHERE expires_at > now())');
  beforeEach(async () => {
    await sql(p, `DELETE FROM refresh_tokens WHERE token_hash LIKE 'limpeza-%'`);
    await semear();
  });

  it('depois do envio, apaga só sessões vencidas há mais de 7 dias e registros com mais de 90', async () => {
    const antes = await contas();
    const { codigo, saida } = await rodar(p, BACKUP);
    assert.equal(codigo, 0, saida);
    assert.deepEqual(await sobrou(), ['limpeza-6', 'log-limpeza-89']);
    assert.equal(await contas(), antes);
  });

  it('se o envio falha, não apaga nada', async () => {
    balde.status = 403;
    await rodar(p, BACKUP);
    assert.equal((await sobrou()).length, 4);
  });
});

describe('restaurar.sh', () => {
  let nova;
  let nome;
  const restaurar = (extra = '') => rodar(nova, `bash deploy/lembra/scripts/restaurar.sh /srv/lembra/${nome} /srv/lembra/chave.txt ${nova.conteiner('postgres')} ${extra}`);
  const tabelas = () => sql(nova, `SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'`);
  const gravarChave = (privada) => nova.linux('umask 077; echo "$K" > /srv/lembra/chave.txt', { K: privada });

  before(async () => {
    await p.linux('rm -rf /srv/lembra/backups');
    await configurar(chave.publica, balde.url);
    assert.equal((await rodar(p, `${BACKUP} --local`)).codigo, 0);
    [nome] = await finais();

    // Uma máquina nova: outras senhas de banco, a mesma MASTER_KEY.
    nova = await criarPilha();
    await nova.linux(`bash deploy/lembra/scripts/gerar-segredos.sh ${DOMINIO} contato@exemplo.com`);
    await docker('run', '--rm', '-v', `lembra-dados-${p.id}:/velha:ro`, '-v', `lembra-dados-${nova.id}:/nova`, 'lembra-teste-linux', 'bash', '-c',
      `cp /velha/backups/${nome} /nova/ && linha=$(grep ^MASTER_KEY= /velha/segredos/api) && for a in api worker; do grep -v ^MASTER_KEY= /nova/segredos/$a > /tmp/x && { cat /tmp/x; echo "$linha"; } > /nova/segredos/$a; done`);
    await nova.composto('up -d --wait postgres');
  }, { timeout: 300_000 });
  after(() => nova?.apagar());

  it('a chave privada não está na máquina que faz o backup', async () => {
    assert.equal(await p.linux('grep -rl "$K" /srv/lembra || echo nada', { K: chave.privada }), 'nada');
  });

  it('com a chave errada, sai com erro e o banco continua vazio', async () => {
    await gravarChave((await nova.linux('age-keygen 2>/dev/null')).match(/AGE-SECRET-KEY-\S+/)[0]);
    assert.notEqual((await restaurar()).codigo, 0);
    assert.equal(await tabelas(), '0');
  });

  it('ida e volta: login, título decifrado e um usuário sem ver o do outro', async () => {
    await gravarChave(chave.privada);
    const { codigo, saida } = await restaurar();
    assert.equal(codigo, 0, saida);
    const publicada = await rodar(nova, `bash deploy/lembra/scripts/publicar.sh ${VERSAO}`, { LEMBRA_ESTABILIDADE: '3' });
    assert.equal(publicada.codigo, 0, publicada.saida);
    await nova.subirBorda();
    await nova.esperarNoAr();
    const login = await nova.pedir('POST', '/api/auth/login', { corpo: { email: ana.email, password: ana.senha } });
    assert.equal(login.status, 200);
    assert.deepEqual(await nova.titulos(lerSessao(login)), ['Titulo-Restaurado']);
    assert.deepEqual(await nova.titulos(await nova.cadastrar()), []);
  });

  it('recusa um banco que já tem tabelas, sem alterar nada', async () => {
    const contar = () => sql(nova, 'SELECT count(*) FROM users');
    const antes = await contar();
    const { codigo, saida } = await restaurar();
    assert.equal(codigo, 2, saida);
    assert.match(saida, /não está vazio/);
    assert.equal(await contar(), antes);
  });
});
