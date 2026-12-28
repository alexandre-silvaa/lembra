import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadApiConfig } from '../config.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import { allowAll, makeCall, signUp, testEnv, type Session } from '../testing/session.js';

let db: TestDb;
let app: FastifyInstance;
let call: ReturnType<typeof makeCall>;
let ana: Session;
let bia: Session;

const sub = (n: number | string = 1, extra: object = {}) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/dispositivo-${n}`,
  keys: { p256dh: `chave-p256dh-${n}`, auth: `auth-${n}` },
  ...extra,
});

const rows = () => db.adminPool.query('select user_id, endpoint, p256dh, auth from push_subscriptions order by endpoint');

beforeAll(async () => {
  db = await setupTestDb();
  app = await buildApp({ config: loadApiConfig(testEnv), pool: db.appPool, redis: {} as Redis, limiter: allowAll });
  call = makeCall(app);
});

afterAll(async () => {
  await app.close();
  await db.close();
});

beforeEach(async () => {
  await db.adminPool.query('truncate users cascade');
  ana = await signUp(app, 'ana@exemplo.com');
  bia = await signUp(app, 'bia@exemplo.com');
});

describe('GET /push/vapid-public-key', () => {
  it('devolve a chave pública, nunca a privada', async () => {
    const res = await call(ana, 'GET', '/push/vapid-public-key');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ publicKey: 'chave-publica-vapid-de-teste' });
    expect(res.body).not.toContain('PRIVADA');
  });
});

describe('autenticação', () => {
  it('sem sessão as três rotas dão 401; POST e DELETE sem CSRF dão 403', async () => {
    expect((await call(null, 'GET', '/push/vapid-public-key')).statusCode).toBe(401);
    expect((await call(null, 'POST', '/push/subscriptions', sub())).statusCode).toBe(401);
    expect((await call(null, 'DELETE', '/push/subscriptions', { endpoint: sub().endpoint })).statusCode).toBe(401);
    expect((await call(ana, 'POST', '/push/subscriptions', sub(), false)).statusCode).toBe(403);
    expect((await call(ana, 'DELETE', '/push/subscriptions', { endpoint: sub().endpoint }, false)).statusCode).toBe(403);
  });
});

describe('POST /push/subscriptions', () => {
  it('registrar a mesma assinatura duas vezes mantém uma só linha', async () => {
    expect((await call(ana, 'POST', '/push/subscriptions', sub())).statusCode).toBe(204);
    expect((await call(ana, 'POST', '/push/subscriptions', sub())).statusCode).toBe(204);
    const r = await rows();
    expect(r.rowCount).toBe(1);
    expect(r.rows[0].user_id).toBe(ana.id);
  });

  it('registrar de novo atualiza as chaves da assinatura', async () => {
    await call(ana, 'POST', '/push/subscriptions', sub());
    await call(ana, 'POST', '/push/subscriptions', { ...sub(), keys: { p256dh: 'nova-chave', auth: 'novo-auth' } });
    const r = await rows();
    expect(r.rowCount).toBe(1);
    expect(r.rows[0]).toMatchObject({ p256dh: 'nova-chave', auth: 'novo-auth' });
  });

  it('recusa endpoint http:// com 422', async () => {
    const res = await call(ana, 'POST', '/push/subscriptions', sub(1, { endpoint: 'http://fcm.googleapis.com/fcm/send/x' }));
    expect(res.statusCode).toBe(422);
    expect((await rows()).rowCount).toBe(0);
  });

  it('recusa endpoint de fora dos serviços de push conhecidos (evita SSRF) com 422', async () => {
    for (const endpoint of [
      'https://evil.example.com/push',
      'https://169.254.169.254/latest/meta-data',
      'https://localhost/x',
      'https://fcm.googleapis.com.evil.example.com/x',
      'https://evilfcm.googleapis.com@evil.example.com/x',
      'https://user:senha@fcm.googleapis.com/x',
    ]) {
      expect((await call(ana, 'POST', '/push/subscriptions', sub(1, { endpoint }))).statusCode).toBe(422);
    }
    expect((await rows()).rowCount).toBe(0);
  });

  it('aceita os serviços de push dos principais navegadores', async () => {
    for (const endpoint of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ]) {
      expect((await call(ana, 'POST', '/push/subscriptions', sub(1, { endpoint }))).statusCode).toBe(204);
    }
  });

  it('corpo malformado, chaves ausentes ou gigantes dão 422', async () => {
    expect((await call(ana, 'POST', '/push/subscriptions', {})).statusCode).toBe(422);
    expect((await call(ana, 'POST', '/push/subscriptions', { endpoint: sub().endpoint })).statusCode).toBe(422);
    expect((await call(ana, 'POST', '/push/subscriptions', sub(1, { keys: { p256dh: '', auth: 'a' } }))).statusCode).toBe(422);
    expect((await call(ana, 'POST', '/push/subscriptions', sub(1, { keys: { p256dh: 'x'.repeat(500), auth: 'a' } }))).statusCode).toBe(422);
    expect((await call(ana, 'POST', '/push/subscriptions', sub(1, { endpoint: `https://fcm.googleapis.com/${'x'.repeat(3000)}` }))).statusCode).toBe(422);
  });

  it('limita a 10 assinaturas por usuário; reassinar uma existente continua valendo', async () => {
    for (let i = 1; i <= 10; i++) expect((await call(ana, 'POST', '/push/subscriptions', sub(i))).statusCode).toBe(204);
    expect((await call(ana, 'POST', '/push/subscriptions', sub(11))).statusCode).toBe(422);
    expect((await call(ana, 'POST', '/push/subscriptions', sub(5))).statusCode).toBe(204);
    expect((await call(bia, 'POST', '/push/subscriptions', sub(11))).statusCode).toBe(204);
  });

  it('navegador compartilhado: quem assina depois fica com a assinatura, e o usuário anterior perde o acesso', async () => {
    await call(ana, 'POST', '/push/subscriptions', sub());
    expect((await call(bia, 'POST', '/push/subscriptions', sub())).statusCode).toBe(204);
    const r = await rows();
    expect(r.rowCount).toBe(1);
    expect(r.rows[0].user_id).toBe(bia.id);
    expect((await call(ana, 'DELETE', '/push/subscriptions', { endpoint: sub().endpoint })).statusCode).toBe(404);
  });
});

describe('DELETE /push/subscriptions', () => {
  it('remove a própria assinatura: 204 e depois 404', async () => {
    await call(ana, 'POST', '/push/subscriptions', sub());
    expect((await call(ana, 'DELETE', '/push/subscriptions', { endpoint: sub().endpoint })).statusCode).toBe(204);
    expect((await rows()).rowCount).toBe(0);
    expect((await call(ana, 'DELETE', '/push/subscriptions', { endpoint: sub().endpoint })).statusCode).toBe(404);
  });

  it('usuário A não remove a assinatura de B (404) e ela continua lá', async () => {
    await call(bia, 'POST', '/push/subscriptions', sub());
    expect((await call(ana, 'DELETE', '/push/subscriptions', { endpoint: sub().endpoint })).statusCode).toBe(404);
    const r = await rows();
    expect(r.rowCount).toBe(1);
    expect(r.rows[0].user_id).toBe(bia.id);
  });

  it('corpo sem endpoint dá 422', async () => {
    expect((await call(ana, 'DELETE', '/push/subscriptions', {})).statusCode).toBe(422);
  });
});
