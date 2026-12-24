import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import { docker } from './docker.mjs';
import { construirImagens, criarPilha, DOMINIO, VERSAO } from './pilha.mjs';

let p;
let site; // faz o papel do endereço público
let statusDoSite = 200;

async function verificar(env = {}) {
  const comum = { LEMBRA_VERSAO: VERSAO, LEMBRA_URL: `http://host.docker.internal:${site.address().port}`, ...env };
  try {
    return { codigo: 0, saida: await p.linux('bash deploy/lembra/scripts/verificar.sh 2>&1', comum) };
  } catch (err) {
    return { codigo: err.code, saida: err.stdout.trim() };
  }
}
const sql = (texto) => docker('exec', p.conteiner('postgres'), 'psql', '-U', 'postgres', '-d', 'lembra', '-v', 'ON_ERROR_STOP=1', '-qAtc', texto);
const enviadoHa = (horas) =>
  p.linux(`mkdir -p /srv/lembra/backups && echo "$(date -u -d '${horas} hours ago' +%Y-%m-%dT%H:%M:%SZ) lembra-x.tar.age" > /srv/lembra/backups/ultimo-envio`);

before(async () => {
  await construirImagens();
  site = http.createServer((_req, res) => res.writeHead(statusDoSite).end());
  await new Promise((ok) => site.listen(0, process.platform === 'linux' ? '0.0.0.0' : '127.0.0.1', ok));
  p = await criarPilha();
  await p.linux(`bash deploy/lembra/scripts/gerar-segredos.sh ${DOMINIO} contato@exemplo.com && touch /srv/lembra/segredos/backup && echo ${VERSAO} > /srv/lembra/versao`);
  await p.composto('up -d');
}, { timeout: 900_000 });
after(async () => {
  await p?.apagar();
  await new Promise((ok) => site.close(ok));
});
beforeEach(async () => {
  statusDoSite = 200;
  await enviadoHa(1);
});

describe('verificar.sh', () => {
  it('com tudo no ar, sai com 0 e diz que está tudo certo', async () => {
    const { codigo, saida } = await verificar();
    assert.equal(codigo, 0, saida);
    assert.equal(saida, 'Tudo certo.');
  });

  /** Cada problema sai com 1 e com a sua frase, e só ela. */
  const problema = async (frase, env) => {
    const { codigo, saida } = await verificar(env);
    assert.equal(codigo, 1, saida);
    assert.match(saida, frase);
    assert.equal(saida.split('\n').length, 1, saida);
  };

  it('worker parado', async () => {
    await docker('stop', p.conteiner('worker'));
    try {
      await problema(/worker não está rodando/);
    } finally {
      await docker('start', p.conteiner('worker'));
    }
  });

  it('endereço público com erro', async () => {
    statusDoSite = 502;
    await problema(/endereço público/);
  });

  it('lembrete vencido há mais de 2 minutos sem sair; o de 1 minuto ainda não conta', async () => {
    await docker('pause', p.conteiner('worker')); // continua "rodando", mas não envia
    try {
      await sql(`INSERT INTO users (id, email, password_hash, data_key_enc) VALUES ('00000000-0000-4000-8000-000000000001', 'v@exemplo.com', 'x', 'x');
        INSERT INTO reminders (user_id, title_enc, due_at, notify_at, timezone) SELECT '00000000-0000-4000-8000-000000000001', 'x', t, t, 'UTC' FROM (SELECT now() - interval '1 minute' AS t) x`);
      assert.equal((await verificar()).codigo, 0);
      await sql(`UPDATE reminders SET notify_at = now() - interval '3 minutes'`);
      await problema(/Há 1 aviso/);
    } finally {
      await sql(`DELETE FROM users WHERE email = 'v@exemplo.com'`);
      await docker('unpause', p.conteiner('worker'));
    }
  });

  it('último envio de backup com mais de 26 horas; com 25 ainda está bom', async () => {
    await enviadoHa(25);
    assert.equal((await verificar()).codigo, 0);
    await enviadoHa(27);
    await problema(/backup.*26 horas/);
  });

  it('backup nunca enviado', async () => {
    await p.linux('rm /srv/lembra/backups/ultimo-envio');
    await problema(/backup.*nunca/);
  });

  it('disco acima do limite', async () => {
    await problema(/disco/, { LEMBRA_DISCO_MAX: '0' });
  });

  it('banco parado aparece, e a verificação continua até o fim', async () => {
    await docker('stop', p.conteiner('postgres'));
    try {
      const { codigo, saida } = await verificar({ LEMBRA_DISCO_MAX: '0' });
      assert.equal(codigo, 1);
      assert.match(saida, /postgres não está rodando/);
      assert.match(saida, /disco/);
    } finally {
      await docker('start', p.conteiner('postgres'));
    }
  });
});
