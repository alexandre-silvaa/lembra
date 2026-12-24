import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { docker, esperar, sufixo } from './docker.mjs';

const id = sufixo();
const rede = `lembra-teste-${id}`;
const imagem = `lembra-web:teste-${id}`;
const web = `lembra-web-${id}`;
const api = `lembra-api-falsa-${id}`;
let base;

// Devolve o que recebeu, com cabeçalhos próprios para conferir se passam intactos.
const API_FALSA = `require('http').createServer((q, r) => {
  r.writeHead(200, { 'content-type': 'application/json', 'content-security-policy': 'da-api', 'cache-control': 'da-api' });
  r.end(JSON.stringify({ url: q.url, xff: q.headers['x-forwarded-for'] }));
}).listen(3000)`;

const CSP =
  "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

before(async () => {
  await docker('build', '-t', imagem, '-f', 'apps/web/Dockerfile', '--build-arg', 'VERSAO=versao-de-teste', '.');
  await docker('network', 'create', rede);
  await docker('run', '-d', '--name', api, '--network', rede, '--network-alias', 'api', 'node:22-slim', 'node', '-e', API_FALSA);
  // As mesmas restrições do Compose de produção.
  await docker(
    'run', '-d', '--name', web, '--network', rede, '-p', '127.0.0.1::8080',
    '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', imagem,
  );
  const porta = (await docker('port', web, '8080')).split('\n')[0].split(':').pop();
  base = `http://127.0.0.1:${porta}`;
  await esperar(async () => assert.equal((await fetch(`${base}/api/health`)).status, 200));
}, { timeout: 600_000 });

after(async () => {
  await docker('rm', '-f', web, api).catch(() => undefined);
  await docker('network', 'rm', rede).catch(() => undefined);
  await docker('rmi', '-f', imagem).catch(() => undefined);
});

describe('páginas', () => {
  for (const caminho of ['/', '/novo', '/lembretes/x/editar']) {
    it(`${caminho} devolve o app, sem cache e com os cabeçalhos de segurança`, async () => {
      const res = await fetch(base + caminho);
      assert.equal(res.status, 200);
      assert.match(await res.text(), /<div id="root">/);
      assert.equal(res.headers.get('cache-control'), 'no-cache');
      assert.equal(res.headers.get('content-security-policy'), CSP);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('referrer-policy'), 'same-origin');
      assert.equal(res.headers.get('server'), null);
    });
  }

  it('sw.js e o manifesto são sempre conferidos, com o tipo certo', async () => {
    for (const [caminho, tipo] of [['/sw.js', /javascript/], ['/manifest.webmanifest', /manifest\+json/]]) {
      const res = await fetch(base + caminho);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-cache');
      assert.match(res.headers.get('content-type'), tipo);
    }
  });
});

describe('arquivos com hash no nome', () => {
  it('ficam em cache por um ano e trazem a versão do build', async () => {
    const html = await (await fetch(base)).text();
    const script = html.match(/\/assets\/[^"]+\.js/)[0];
    const res = await fetch(base + script);
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.match(await res.text(), /versao-de-teste/);
  });

  for (const caminho of ['/assets/nao-existe.js', '/icons/nao-existe.png']) {
    it(`${caminho} dá 404, sem o HTML do app e sem cache longo`, async () => {
      const res = await fetch(base + caminho);
      assert.equal(res.status, 404);
      assert.doesNotMatch(await res.text(), /<div id="root">/);
      assert.doesNotMatch(res.headers.get('cache-control') ?? '', /immutable/);
    });
  }
});

describe('/api', () => {
  it('chega à API sem o prefixo, e a resposta não é alterada', async () => {
    const res = await fetch(`${base}/api/reminders?status=pending`);
    assert.equal((await res.json()).url, '/reminders?status=pending');
    assert.equal(res.headers.get('content-security-policy'), 'da-api');
    assert.equal(res.headers.get('cache-control'), 'da-api');
  });

  it('mantém o IP informado pelo proxy da frente, que está numa rede privada', async () => {
    const res = await fetch(`${base}/api/x`, { headers: { 'x-forwarded-for': '203.0.113.9' } });
    assert.match((await res.json()).xff, /^203\.0\.113\.9, /);
  });
});

it('não roda como root', async () => {
  assert.notEqual(await docker('exec', web, 'id', '-u'), '0');
});
