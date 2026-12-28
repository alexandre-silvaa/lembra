import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { docker, sufixo } from './docker.mjs';
import { construirImagens, criarPilha, DOMINIO, VERSAO } from './pilha.mjs';

const id = sufixo();
const A = `a-${id}`;
const B = `b-${id}`;
const API_QUEBRADA = `api-quebrada-${id}`;
const WORKER_QUEBRADO = `worker-quebrado-${id}`;
const MIGRACAO_QUEBRADA = `migracao-quebrada-${id}`;
const TAGS = [A, B, API_QUEBRADA, WORKER_QUEBRADO, MIGRACAO_QUEBRADA];

/** Uma versão nova a partir da atual: muda a imagem da API como `linhas` mandar. */
async function criarVersao(tag, linhas = 'LABEL teste=1') {
  const pasta = await mkdtemp(join(tmpdir(), 'lembra-versao-'));
  try {
    await writeFile(join(pasta, 'Dockerfile'), `FROM lembra-api:${VERSAO}\n${linhas}\n`);
    await docker('build', '-q', '-t', `lembra-api:${tag}`, pasta);
    await docker('tag', `lembra-web:${VERSAO}`, `lembra-web:${tag}`);
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}
const migracao = (sql) => `USER root\nRUN printf '%s\\n' '-- Up Migration' '${sql}' > migrations/1999999999999_teste.sql\nUSER node`;

async function preparar() {
  const p = await criarPilha();
  await p.linux(`bash deploy/lembra/scripts/gerar-segredos.sh ${DOMINIO} contato@exemplo.com`);
  p.publicar = async (args, env = {}) => {
    try {
      const saida = await p.linux(`bash deploy/lembra/scripts/publicar.sh ${args} 2>&1`, { LEMBRA_ESTABILIDADE: '5', ...env });
      return { codigo: 0, saida };
    } catch (err) {
      return { codigo: err.code, saida: err.stdout };
    }
  };
  p.estado = (arquivo) => p.linux(`cat /srv/lembra/${arquivo} 2>/dev/null || echo ausente`);
  p.imagem = (servico) => docker('inspect', '-f', '{{.Config.Image}}', p.conteiner(servico));
  p.inicio = (servico) => docker('inspect', '-f', '{{.State.StartedAt}}', p.conteiner(servico));
  return p;
}

before(async () => {
  await construirImagens();
  await criarVersao(A);
  await criarVersao(B, migracao('CREATE TABLE so_da_b (id int);'));
  await criarVersao(API_QUEBRADA, 'CMD ["node", "-e", "setInterval(() => {}, 1000)"]');
  await criarVersao(WORKER_QUEBRADO, 'USER root\nRUN echo "process.exit(1)" > dist/worker.js\nUSER node');
  await criarVersao(MIGRACAO_QUEBRADA, migracao('SELECT coluna_que_nao_existe;'));
}, { timeout: 900_000 });

after(async () => {
  for (const tag of TAGS) await docker('rmi', `lembra-api:${tag}`, `lembra-web:${tag}`).catch(() => undefined);
});

describe('publicar.sh', () => {
  let p;
  let ana;

  before(async () => {
    p = await preparar();
    const primeira = await p.publicar(A);
    assert.equal(primeira.codigo, 0, primeira.saida);
    await p.subirBorda();
    await p.esperarNoAr();
    ana = await p.cadastrar();
    await p.criarLembrete(ana, 'Continua aqui');
  }, { timeout: 300_000 });
  after(() => p?.apagar());

  /** O que toda falha promete: a versão A no ar, com os dados, e o estado como estava. */
  async function conferirVersaoA() {
    assert.equal(await p.estado('versao'), A);
    for (const servico of ['web', 'api', 'worker']) assert.match(await p.imagem(servico), new RegExp(`:${A}$`), servico);
    await p.esperarNoAr();
    assert.deepEqual(await p.titulos(ana), ['Continua aqui']);
  }

  it('a primeira publicação não deixa versão anterior, e voltar explica isso', async () => {
    assert.equal(await p.estado('versao-anterior'), 'ausente');
    const { codigo, saida } = await p.publicar('--voltar');
    assert.equal(codigo, 2);
    assert.match(saida, /Não há versão anterior/);
  });

  for (const args of ['', '"a;reboot"', '../a', '"a b"', '-x', 'a b', '--voltar a']) {
    it(`recusa os argumentos: ${args || '(nenhum)'}`, async () => {
      assert.equal((await p.publicar(args)).codigo, 2);
    });
  }

  it('versão inexistente: sai com 1 sem tocar no que está no ar', async () => {
    const antes = await p.inicio('api');
    const { codigo, saida } = await p.publicar(`nao-existe-${id}`);
    assert.equal(codigo, 1, saida);
    assert.equal(await p.inicio('api'), antes);
    await conferirVersaoA();
  });

  it('migração que falha: sai com 1 sem tocar no que está no ar', async () => {
    const antes = await p.inicio('api');
    const { codigo, saida } = await p.publicar(MIGRACAO_QUEBRADA);
    assert.equal(codigo, 1, saida);
    assert.match(saida, /coluna_que_nao_existe/);
    assert.equal(await p.inicio('api'), antes);
    await conferirVersaoA();
  });

  it('API que não fica saudável: a anterior volta, e sai com 1', async () => {
    const { codigo, saida } = await p.publicar(API_QUEBRADA, { LEMBRA_PRAZO: '25' });
    assert.equal(codigo, 1, saida);
    assert.match(saida, /voltou/);
    await conferirVersaoA();
  });

  it('worker que reinicia sem parar: a anterior volta, e sai com 1', async () => {
    const { codigo, saida } = await p.publicar(WORKER_QUEBRADO);
    assert.equal(codigo, 1, saida);
    await conferirVersaoA();
  });

  it('duas ao mesmo tempo: só uma publica, a outra sai com 2; depois, voltar traz a A de volta', async () => {
    const duas = await Promise.all([p.publicar(B), p.publicar(B)]);
    assert.deepEqual(duas.map((r) => r.codigo).sort(), [0, 2], duas.map((r) => r.saida).join('\n---\n'));
    assert.equal(await p.estado('versao'), B);
    assert.equal(await p.estado('versao-anterior'), A);
    assert.match(await p.imagem('api'), new RegExp(`:${B}$`));

    // Publicar a mesma de novo não pode perder para onde voltar.
    assert.equal((await p.publicar(B)).codigo, 0);
    assert.equal(await p.estado('versao-anterior'), A);

    // A B criou uma tabela que a A não conhece: a A precisa subir mesmo assim.
    const volta = await p.publicar('--voltar');
    assert.equal(volta.codigo, 0, volta.saida);
    assert.equal(await p.estado('versao-anterior'), B);
    await conferirVersaoA();
  });
});

describe('primeira publicação que falha', () => {
  let p;
  before(async () => (p = await preparar()));
  after(() => p?.apagar());

  it('sai com 3, diz que não há nada no ar e não grava versão', async () => {
    const { codigo, saida } = await p.publicar(API_QUEBRADA, { LEMBRA_PRAZO: '25' });
    assert.equal(codigo, 3, saida);
    assert.match(saida, /nenhuma versão no ar/i);
    assert.equal(await p.estado('versao'), 'ausente');
  });

  it('depois de corrigir, publica normalmente', async () => {
    const { codigo, saida } = await p.publicar(A);
    assert.equal(codigo, 0, saida);
    assert.equal(await p.estado('versao'), A);
  });
});

describe('imagens antigas', () => {
  const registro = `teste.invalid/${id}/`;
  const versoes = ['v1', 'v2', 'v3'];
  const comRegistro = { LEMBRA_REGISTRO: registro };
  let p;
  before(async () => {
    p = await preparar();
  });
  after(async () => {
    await p?.apagar();
    for (const v of versoes) for (const app of ['api', 'web']) await docker('rmi', `${registro}lembra-${app}:${v}`).catch(() => undefined);
  });

  it('ficam só a que está no ar e a anterior, para o disco não encher', async () => {
    for (const v of versoes) {
      // Como na VM: cada versão só chega na hora de ser publicada.
      for (const app of ['api', 'web']) await docker('tag', `lembra-${app}:${VERSAO}`, `${registro}lembra-${app}:${v}`);
      const { codigo, saida } = await p.publicar(v, comRegistro);
      assert.equal(codigo, 0, saida);
    }
    const restantes = (await docker('images', '--format', '{{.Repository}}:{{.Tag}}')).split('\n').filter((nome) => nome.startsWith(registro)).sort();
    assert.deepEqual(restantes, ['api:v2', 'api:v3', 'web:v2', 'web:v3'].map((nome) => `${registro}lembra-${nome}`));
    assert.equal((await p.publicar('--voltar', comRegistro)).codigo, 0);
    assert.equal(await p.estado('versao'), 'v2');
  });
});
