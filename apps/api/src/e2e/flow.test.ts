import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadApiConfig } from '../config.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import type { PushPayload, PushResult, PushSender } from '../push/sender.js';
import { testEnv } from '../testing/session.js';
import { processDueReminders } from '../worker/process-due.js';

const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';
const TEST_DB = 4;
const config = loadApiConfig({ ...testEnv, REDIS_URL });

let db: TestDb;
let redis: Redis;
let app: FastifyInstance;

type Cookies = { access: string; refresh: string; csrf: string };
type Sent = { endpoint: string; payload: PushPayload };

const sent: Sent[] = [];
const sender: PushSender = {
  async send(sub, payload): Promise<PushResult> {
    sent.push({ endpoint: sub.endpoint, payload });
    return 'ok';
  },
};

const cookiesOf = (res: Awaited<ReturnType<FastifyInstance['inject']>>): Cookies => ({
  access: res.cookies.find((c) => c.name === 'access')!.value,
  refresh: res.cookies.find((c) => c.name === 'refresh')!.value,
  csrf: res.cookies.find((c) => c.name === 'csrf')!.value,
});

function as(c: Cookies | null, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  return app.inject({
    method,
    url,
    payload,
    remoteAddress: '10.20.30.40',
    cookies: c ? { access: c.access, refresh: c.refresh, csrf: c.csrf } : {},
    headers: c ? { 'x-csrf-token': c.csrf } : {},
  });
}

const credentials = (email: string) => ({ email, password: 'Senha-bem-longa-1' });

async function signUpAndLogin(email: string): Promise<{ id: string; cookies: Cookies }> {
  const reg = await app.inject({
    method: 'POST',
    url: '/auth/register',
    remoteAddress: '10.20.30.40',
    payload: { ...credentials(email), timezone: 'America/Sao_Paulo' },
  });
  expect(reg.statusCode).toBe(201);
  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    remoteAddress: '10.20.30.40',
    payload: credentials(email),
  });
  expect(login.statusCode).toBe(200);
  return { id: reg.json().id, cookies: cookiesOf(login) };
}

beforeAll(async () => {
  db = await setupTestDb();
  redis = new Redis(REDIS_URL, { db: TEST_DB });
  app = await buildApp({ config, pool: db.appPool, redis });
});

afterAll(async () => {
  await app.close();
  await redis.quit();
  await db.close();
});

beforeEach(async () => {
  await redis.flushdb();
  await db.adminPool.query('truncate users cascade');
  await db.adminPool.query('truncate audit_log');
  sent.length = 0;
});

describe('fluxo completo', () => {
  it('cadastro → login → criar lembrete → worker envia → histórico → isolamento', async () => {
    const ana = await signUpAndLogin('ana@exemplo.com');
    const bia = await signUpAndLogin('bia@exemplo.com');

    // Ana e Bia registram o próprio aparelho para receber notificações.
    const anaEndpoint = 'https://fcm.googleapis.com/fcm/send/aparelho-da-ana';
    const biaEndpoint = 'https://fcm.googleapis.com/fcm/send/aparelho-da-bia';
    for (const [who, endpoint] of [[ana, anaEndpoint], [bia, biaEndpoint]] as const) {
      const sub = await as(who.cookies, 'POST', '/push/subscriptions', {
        endpoint,
        keys: { p256dh: 'chave-p256dh', auth: 'chave-auth' },
      });
      expect(sub.statusCode).toBe(204);
    }

    // Ana cria um lembrete para daqui a 1 hora.
    const created = await as(ana.cookies, 'POST', '/reminders', {
      title: 'Dentista 🦷 às 14h',
      note: 'Levar o exame de raio-x',
      dueAt: new Date(Date.now() + 3600_000).toISOString(),
      timezone: 'America/Sao_Paulo',
    });
    expect(created.statusCode).toBe(201);
    const reminder = created.json();

    // No banco o texto não existe em claro.
    const raw = await db.adminPool.query('select title_enc, note_enc from reminders');
    expect(raw.rows[0].title_enc.toString('utf8')).not.toContain('Dentista');
    expect(raw.rows[0].note_enc.toString('utf8')).not.toContain('raio-x');

    // Antes da hora o worker não envia nada.
    const early = await processDueReminders({ pool: db.workerPool, masterKey: config.masterKey, actionSecret: config.jwtSecret, sender, now: () => new Date() });
    expect(early).toEqual({ sent: 0, retried: 0, failed: 0 });

    // Duas horas depois, o worker envia: só ao aparelho da Ana, com o título decifrado.
    const late = await processDueReminders({
      pool: db.workerPool,
      masterKey: config.masterKey,
      actionSecret: config.jwtSecret,
      sender,
      now: () => new Date(Date.now() + 2 * 3600_000),
    });
    expect(late).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.endpoint).toBe(anaEndpoint);
    expect(sent[0]!.payload).toMatchObject({ reminderId: reminder.id, title: 'Dentista 🦷 às 14h' });

    // Notificado mas sem ação: segue na lista de pendentes, como "sent".
    const pending = (await as(ana.cookies, 'GET', '/reminders?status=pending')).json();
    expect(pending.items.map((r: { id: string; status: string }) => [r.id, r.status])).toEqual([[reminder.id, 'sent']]);
    expect((await as(ana.cookies, 'GET', '/reminders?status=history')).json().items).toEqual([]);

    // Ana conclui; o lembrete vai para o histórico.
    expect((await as(ana.cookies, 'POST', `/reminders/${reminder.id}/complete`)).json().status).toBe('done');
    const history = (await as(ana.cookies, 'GET', '/reminders?status=history')).json();
    expect(history.items).toMatchObject([{ id: reminder.id, title: 'Dentista 🦷 às 14h', note: 'Levar o exame de raio-x', status: 'done' }]);
    expect((await as(ana.cookies, 'GET', '/reminders?status=pending')).json().items).toEqual([]);

    // Bia não vê nada de Ana e não consegue agir sobre o lembrete dela.
    for (const status of ['pending', 'history']) {
      expect((await as(bia.cookies, 'GET', `/reminders?status=${status}`)).json().items).toEqual([]);
    }
    expect((await as(bia.cookies, 'GET', `/reminders/${reminder.id}`)).statusCode).toBe(404);
    expect((await as(bia.cookies, 'PATCH', `/reminders/${reminder.id}`, { title: 'invadido' })).statusCode).toBe(404);
    expect((await as(bia.cookies, 'DELETE', `/reminders/${reminder.id}`)).statusCode).toBe(404);
    expect((await as(bia.cookies, 'DELETE', '/push/subscriptions', { endpoint: anaEndpoint })).statusCode).toBe(404);
    expect((await as(ana.cookies, 'GET', `/reminders/${reminder.id}`)).json().title).toBe('Dentista 🦷 às 14h');
  });

  it('sem cookie de sessão, toda rota protegida responde 401', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const calls: [('GET' | 'POST' | 'PATCH' | 'DELETE'), string, object?][] = [
      ['GET', '/me'],
      ['GET', '/reminders?status=pending'],
      ['POST', '/reminders', { title: 'x', dueAt: new Date(Date.now() + 3600_000).toISOString(), timezone: 'UTC' }],
      ['GET', `/reminders/${id}`],
      ['PATCH', `/reminders/${id}`, { title: 'x' }],
      ['DELETE', `/reminders/${id}`],
      ['POST', `/reminders/${id}/complete`],
      ['POST', `/reminders/${id}/snooze`, { minutes: 10 }],
      ['GET', '/push/vapid-public-key'],
      ['POST', '/push/subscriptions', { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'a', auth: 'b' } }],
      ['DELETE', '/push/subscriptions', { endpoint: 'https://fcm.googleapis.com/x' }],
    ];
    for (const [method, url, payload] of calls) {
      const res = await as(null, method, url, payload);
      expect([method, url, res.statusCode]).toEqual([method, url, 401]);
    }
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
  });

  it('sessão: refresh renova, logout encerra e o refresh antigo não volta a valer', async () => {
    const ana = await signUpAndLogin('ana@exemplo.com');

    const renewed = await as(ana.cookies, 'POST', '/auth/refresh');
    expect(renewed.statusCode).toBe(200);
    const fresh = cookiesOf(renewed);
    expect((await as(fresh, 'GET', '/me')).statusCode).toBe(200);

    expect((await as(fresh, 'POST', '/auth/logout')).statusCode).toBe(204);
    expect((await as(fresh, 'POST', '/auth/refresh')).statusCode).toBe(401);
    expect((await as(ana.cookies, 'POST', '/auth/refresh')).statusCode).toBe(401); // o anterior, já trocado
  });

  it('a trilha de auditoria registra os eventos, sem senha, e-mail nem token', async () => {
    const ana = await signUpAndLogin('ana@exemplo.com');
    await app.inject({
      method: 'POST',
      url: '/auth/login',
      remoteAddress: '10.20.30.40',
      payload: { email: 'ana@exemplo.com', password: 'senha-errada-123' },
    });
    await as(ana.cookies, 'POST', '/auth/logout');

    const rows = (await db.adminPool.query('select event, user_id, meta from audit_log order by id')).rows;
    expect(rows.map((r) => r.event)).toEqual(['register', 'login_success', 'login_failure', 'logout']);
    expect(rows.every((r) => r.user_id === ana.id)).toBe(true);
    const dump = JSON.stringify(rows);
    for (const secret of ['senha-bem-longa', 'senha-errada', 'exemplo.com', ana.cookies.access, ana.cookies.refresh]) {
      expect(dump).not.toContain(secret);
    }
  });
});
