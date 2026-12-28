import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { DateTime } from 'luxon';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadApiConfig } from '../config.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import { signActionToken } from './action-token.js';

const allowAll = { consume: async () => ({ allowed: true, remaining: 99, retryAfterSec: 0 }) };

const env = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://x:x@localhost:5432/x',
  WORKER_DATABASE_URL: 'postgres://x:x@localhost:5432/x',
  REDIS_URL: 'redis://localhost:6379',
  MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  JWT_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres',
  WEB_ORIGIN: 'https://lembra.exemplo.com',
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv',
  VAPID_SUBJECT: 'mailto:contato@exemplo.com',
};

type Session = { access: string; csrf: string; id: string };
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

let db: TestDb;
let app: FastifyInstance;
let ana: Session;
let bia: Session;

const future = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const base = () => ({ title: 'Dentista', dueAt: future(60), timezone: 'America/Sao_Paulo' });

async function signUp(a: FastifyInstance, email: string): Promise<Session> {
  const res = await a.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email, password: 'Senha-bem-longa-1', timezone: 'America/Sao_Paulo' },
  });
  const cookie = (name: string) => res.cookies.find((c) => c.name === name)!.value;
  return { access: cookie('access'), csrf: cookie('csrf'), id: res.json().id };
}

function call(s: Session | null, method: Method, url: string, payload?: object, csrf = true) {
  return app.inject({
    method,
    url,
    payload,
    cookies: s ? { access: s.access, csrf: s.csrf } : {},
    headers: s && csrf ? { 'x-csrf-token': s.csrf } : {},
  });
}

async function create(s: Session, extra: object = {}) {
  const res = await call(s, 'POST', '/reminders', { ...base(), ...extra });
  return { res, body: res.json() };
}

beforeAll(async () => {
  db = await setupTestDb();
  app = await buildApp({ config: loadApiConfig(env), pool: db.appPool, redis: {} as Redis, limiter: allowAll });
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

describe('criar e listar', () => {
  it('cria e lista um lembrete; título e nota voltam idênticos (com emoji)', async () => {
    const { res, body } = await create(ana, { title: 'Dentista 🦷', note: 'Levar o exame ✅ e o convênio' });
    expect(res.statusCode).toBe(201);
    expect(body).toMatchObject({
      title: 'Dentista 🦷',
      note: 'Levar o exame ✅ e o convênio',
      timezone: 'America/Sao_Paulo',
      recurrence: null,
      status: 'pending',
    });
    const list = (await call(ana, 'GET', '/reminders?status=pending')).json();
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toEqual(body);
    expect(list.nextCursor).toBeNull();
    expect((await call(ana, 'GET', `/reminders/${body.id}`)).json()).toEqual(body);
  });

  it('no banco o título e a nota estão cifrados', async () => {
    await create(ana, { title: 'Dentista', note: 'Exame secreto' });
    const raw = await db.adminPool.query('select title_enc, note_enc, notify_at, due_at from reminders');
    expect(raw.rows[0].title_enc.toString('utf8')).not.toContain('Dentista');
    expect(raw.rows[0].note_enc.toString('utf8')).not.toContain('secreto');
    expect(raw.rows[0].notify_at.getTime()).toBe(raw.rows[0].due_at.getTime());
  });

  it('a nota é opcional e uma nota vazia vira null', async () => {
    expect((await create(ana)).body.note).toBeNull();
    expect((await create(ana, { note: '   ' })).body.note).toBeNull();
  });

  it('a lista pendente mostra pending e sent, do mais próximo ao mais distante, sem os concluídos', async () => {
    const late = (await create(ana, { title: 'C', dueAt: future(300) })).body;
    const soon = (await create(ana, { title: 'A', dueAt: future(100) })).body;
    const mid = (await create(ana, { title: 'B', dueAt: future(200) })).body;
    await call(ana, 'POST', `/reminders/${mid.id}/complete`);
    await db.adminPool.query(`update reminders set status = 'sent' where id = $1`, [late.id]);
    const list = (await call(ana, 'GET', '/reminders?status=pending')).json();
    expect(list.items.map((r: { title: string }) => r.title)).toEqual(['A', 'C']);
    expect(soon.status).toBe('pending');
  });

  it('cada usuário lista só os próprios lembretes', async () => {
    await create(ana, { title: 'da Ana' });
    await create(bia, { title: 'da Bia' });
    const list = (await call(bia, 'GET', '/reminders?status=pending')).json();
    expect(list.items.map((r: { title: string }) => r.title)).toEqual(['da Bia']);
  });
});

describe('isolamento entre usuários', () => {
  it('usuário B recebe 404 ao ler, alterar, concluir, adiar ou apagar o lembrete de A', async () => {
    const { body } = await create(ana);
    const id = body.id;
    const results = await Promise.all([
      call(bia, 'GET', `/reminders/${id}`),
      call(bia, 'PATCH', `/reminders/${id}`, { title: 'invadido' }),
      call(bia, 'POST', `/reminders/${id}/complete`),
      call(bia, 'POST', `/reminders/${id}/snooze`, { minutes: 10 }),
      call(bia, 'DELETE', `/reminders/${id}`),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([404, 404, 404, 404, 404]);
    const intact = (await call(ana, 'GET', `/reminders/${id}`)).json();
    expect(intact).toEqual(body);
  });

  it('id que não é UUID dá 404, não erro do banco', async () => {
    expect((await call(ana, 'GET', '/reminders/nao-e-uuid')).statusCode).toBe(404);
    expect((await call(ana, 'DELETE', '/reminders/1')).statusCode).toBe(404);
  });
});

describe('validação', () => {
  it('título com 201 caracteres e nota com 2001 dão 422; 200 e 2000 passam', async () => {
    expect((await create(ana, { title: 'a'.repeat(201) })).res.statusCode).toBe(422);
    expect((await create(ana, { note: 'n'.repeat(2001) })).res.statusCode).toBe(422);
    expect((await create(ana, { title: 'a'.repeat(200), note: 'n'.repeat(2000) })).res.statusCode).toBe(201);
  });

  it('emoji conta como um caractere: 200 emojis passam, 201 não; e voltam idênticos', async () => {
    const ok = await create(ana, { title: '🦷'.repeat(200) });
    expect(ok.res.statusCode).toBe(201);
    expect(ok.body.title).toBe('🦷'.repeat(200));
    expect((await create(ana, { title: '🦷'.repeat(201) })).res.statusCode).toBe(422);
  });

  it('título vazio ou só com espaços dá 422', async () => {
    expect((await create(ana, { title: '' })).res.statusCode).toBe(422);
    expect((await create(ana, { title: '   ' })).res.statusCode).toBe(422);
  });

  it('dueAt mais de 1 minuto no passado dá 422 com a mensagem em português', async () => {
    const { res } = await create(ana, { dueAt: future(-2) });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ message: 'Escolha um horário que ainda não passou.' });
    expect((await create(ana, { dueAt: new Date(Date.now() - 30_000).toISOString() })).res.statusCode).toBe(201);
  });

  it('fuso inválido, data malformada e recorrência desconhecida dão 422', async () => {
    expect((await create(ana, { timezone: 'Marte/Olimpo' })).res.statusCode).toBe(422);
    expect((await create(ana, { dueAt: 'amanhã cedo' })).res.statusCode).toBe(422);
    expect((await create(ana, { recurrence: { freq: 'hourly' } })).res.statusCode).toBe(422);
    expect((await call(ana, 'POST', '/reminders', {})).statusCode).toBe(422);
  });

  it('POST /reminders sem CSRF dá 403 e sem sessão dá 401', async () => {
    expect((await call(ana, 'POST', '/reminders', base(), false)).statusCode).toBe(403);
    expect((await call(null, 'POST', '/reminders', base())).statusCode).toBe(401);
    expect((await call(null, 'GET', '/reminders?status=pending')).statusCode).toBe(401);
  });
});

describe('recorrência', () => {
  it('o servidor fixa o dia e o horário local da série (mensal no dia 31)', async () => {
    // 2030-01-31 12:00 UTC = 09:00 em São Paulo
    const { res, body } = await create(ana, {
      dueAt: '2030-01-31T12:00:00Z',
      recurrence: { freq: 'monthly', anchorDay: 5, anchorTime: '23:59' },
    });
    expect(res.statusCode).toBe(201);
    expect(body.recurrence).toEqual({ freq: 'monthly', anchorDay: 31, anchorTime: '09:00' });
  });

  it('concluir um recorrente ainda pendente cria a próxima ocorrência na mesma série', async () => {
    const { body } = await create(ana, { dueAt: '2030-03-01T12:00:00Z', recurrence: { freq: 'weekly' } });
    const done = await call(ana, 'POST', `/reminders/${body.id}/complete`);
    expect(done.json().status).toBe('done');

    const rows = await db.adminPool.query(
      'select status, due_at, notify_at, series_id from reminders order by due_at',
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows[1].status).toBe('pending');
    expect(rows.rows[1].due_at.toISOString()).toBe('2030-03-08T12:00:00.000Z');
    expect(rows.rows[1].notify_at.toISOString()).toBe('2030-03-08T12:00:00.000Z');
    expect(rows.rows[1].series_id).toBe(rows.rows[0].series_id);

    await call(ana, 'POST', `/reminders/${body.id}/complete`); // repetir não cria outra
    expect((await db.adminPool.query('select 1 from reminders')).rowCount).toBe(2);
  });

  it('concluir uma série esquecida há dias cria só a próxima ocorrência futura, sem rajada de atrasadas', async () => {
    const { body } = await create(ana, { recurrence: { freq: 'daily' } });
    await db.adminPool.query(
      "update reminders set due_at = now() - interval '5 days', notify_at = now() - interval '5 days' where id = $1",
      [body.id],
    );
    await call(ana, 'POST', `/reminders/${body.id}/complete`);
    const next = (await db.adminPool.query("select due_at from reminders where status = 'pending'")).rows;
    expect(next).toHaveLength(1);
    const ahead = next[0].due_at.getTime() - Date.now();
    expect(ahead).toBeGreaterThan(0);
    expect(ahead).toBeLessThanOrEqual(24 * 60 * 60_000 + 60_000);
  });

  it('concluir um lembrete simples não cria nada novo', async () => {
    const { body } = await create(ana);
    await call(ana, 'POST', `/reminders/${body.id}/complete`);
    expect((await db.adminPool.query('select 1 from reminders')).rowCount).toBe(1);
  });

  it('concluir um recorrente que o worker já enviou não duplica a próxima ocorrência', async () => {
    const { body } = await create(ana, { recurrence: { freq: 'daily' } });
    await db.adminPool.query(`update reminders set status = 'sent' where id = $1`, [body.id]);
    await call(ana, 'POST', `/reminders/${body.id}/complete`);
    expect((await db.adminPool.query('select 1 from reminders')).rowCount).toBe(1);
  });
});

describe('repetição por intervalo, concluir', () => {
  const setRecurrence = (id: string, recurrence: object) =>
    db.adminPool.query('update reminders set recurrence = $2::jsonb where id = $1', [id, JSON.stringify(recurrence)]);
  const pendingDue = async () =>
    (await db.adminPool.query("select due_at from reminders where status = 'pending'")).rows.map((r) => r.due_at.getTime());

  it('concluir antes da hora cria a próxima no intervalo', async () => {
    const { body } = await create(ana);
    await setRecurrence(body.id, { freq: 'interval', everyMinutes: 360 });
    await call(ana, 'POST', `/reminders/${body.id}/complete`);
    expect(await pendingDue()).toEqual([new Date(body.dueAt).getTime() + 6 * 3_600_000]);
  });

  it('concluir o último aviso não cria próxima', async () => {
    const { body } = await create(ana);
    const until = new Date(new Date(body.dueAt).getTime() + 3_600_000).toISOString();
    await setRecurrence(body.id, { freq: 'interval', everyMinutes: 360, until });
    expect((await call(ana, 'POST', `/reminders/${body.id}/complete`)).statusCode).toBe(200);
    expect(await pendingDue()).toEqual([]);
  });
});

describe('repetição por intervalo, criar', () => {
  const WINDOW_ERROR = 'O primeiro aviso precisa estar dentro da faixa de horário.';
  const END_ERROR = 'O término precisa ser depois do primeiro aviso.';
  const interval = (extra: object = {}) => ({ freq: 'interval', everyMinutes: 360, ...extra });
  const localDay = (iso: string, days = 0) =>
    DateTime.fromISO(iso, { zone: 'America/Sao_Paulo' }).plus({ days }).toISODate()!;
  const at = (hour: number) =>
    DateTime.now().setZone('America/Sao_Paulo').plus({ days: 1 }).set({ hour, minute: 0, second: 0, millisecond: 0 }).toUTC().toISO()!;

  it('a cada 6 horas por 7 dias: guarda o intervalo e o término', async () => {
    const { res, body } = await create(ana, { recurrence: interval({ end: { type: 'days', days: 7 } }) });
    expect(res.statusCode).toBe(201);
    expect(body.recurrence).toEqual({
      freq: 'interval',
      everyMinutes: 360,
      until: new Date(new Date(body.dueAt).getTime() + 7 * 24 * 3_600_000).toISOString(),
    });
  });

  it('com faixa e sem término; todo dia também aceita término', async () => {
    const window = { start: '08:00', end: '22:00' };
    const a = await create(ana, { dueAt: at(10), recurrence: interval({ window, end: null }) });
    expect(a.body.recurrence).toEqual({ freq: 'interval', everyMinutes: 360, window });
    const b = await create(ana, { dueAt: at(10), recurrence: { freq: 'daily', end: { type: 'days', days: 10 } } });
    expect(b.body.recurrence).toMatchObject({ freq: 'daily', anchorTime: '10:00', until: expect.any(String) });
  });

  it.each([
    ['14 minutos', { everyMinutes: 14 }],
    ['1441 minutos', { everyMinutes: 1441 }],
    ['minutos quebrados', { everyMinutes: 90.5 }],
    ['0 dias', { end: { type: 'days', days: 0 } }],
    ['366 dias', { end: { type: 'days', days: 366 } }],
    ['faixa invertida', { window: { start: '22:00', end: '08:00' } }],
    ['faixa de um instante', { window: { start: '08:00', end: '08:00' } }],
    ['data que não existe', { end: { type: 'date', date: '2027-02-30' } }],
  ])('%s dá 422', async (_name, extra) => {
    expect((await create(ana, { recurrence: interval(extra) })).res.statusCode).toBe(422);
  });

  it('primeiro aviso fora da faixa e término antes do aviso dão 422 com a mensagem certa', async () => {
    const out = await create(ana, { dueAt: at(6), recurrence: interval({ window: { start: '08:00', end: '22:00' } }) });
    expect([out.res.statusCode, out.body.message]).toEqual([422, WINDOW_ERROR]);
    const early = await create(ana, { dueAt: at(10), recurrence: interval({ end: { type: 'date', date: localDay(at(10), -1) } }) });
    expect([early.res.statusCode, early.body.message]).toEqual([422, END_ERROR]);
  });

  it('término em data: o próprio dia vale, 366 dias depois vale, 367 não', async () => {
    const end = (days: number) => interval({ end: { type: 'date', date: localDay(at(10), days) } });
    expect((await create(ana, { dueAt: at(10), recurrence: end(0) })).res.statusCode).toBe(201);
    expect((await create(ana, { dueAt: at(10), recurrence: end(366) })).res.statusCode).toBe(201);
    expect((await create(ana, { dueAt: at(10), recurrence: end(367) })).res.statusCode).toBe(422);
  });
});

describe('repetição por intervalo, editar', () => {
  const HOUR = 3_600_000;
  const patch = (id: string, payload: object, who = ana) => call(who, 'PATCH', `/reminders/${id}`, payload);
  const pending = async () =>
    (await db.adminPool.query("select id, due_at, notify_at, recurrence from reminders where status = 'pending' order by due_at")).rows;
  const every6h = { freq: 'interval', everyMinutes: 360, end: { type: 'days', days: 7 } };

  /** Uma ocorrência enviada há 1 hora e a próxima, pendente, daqui a 5. */
  async function sentSeries(recurrence: object = every6h) {
    const { body } = await create(ana, { recurrence });
    const due = new Date(Date.now() - HOUR);
    await db.adminPool.query(`update reminders set status = 'sent', due_at = $2, notify_at = $2 where id = $1`, [body.id, due]);
    const next = await db.adminPool.query(
      `insert into reminders (user_id, series_id, title_enc, due_at, timezone, recurrence, notify_at)
       select user_id, series_id, title_enc, $2, timezone, recurrence, $2 from reminders where id = $1 returning id`,
      [body.id, new Date(due.getTime() + 6 * HOUR)],
    );
    return { id: body.id as string, nextId: next.rows[0].id as string, due, until: body.recurrence.until as string };
  }

  it('mudar só o título mantém intervalo, faixa e término', async () => {
    const { body } = await create(ana, { recurrence: every6h });
    expect((await patch(body.id, { title: 'Outro' })).json().recurrence).toEqual(body.recurrence);
  });

  it('mudar o intervalo sem mandar o término mantém o término; null tira', async () => {
    const { body } = await create(ana, { recurrence: every6h });
    const kept = (await patch(body.id, { recurrence: { freq: 'interval', everyMinutes: 240 } })).json();
    expect(kept.recurrence).toEqual({ freq: 'interval', everyMinutes: 240, until: body.recurrence.until });
    const cleared = (await patch(body.id, { recurrence: { freq: 'interval', everyMinutes: 240, end: null } })).json();
    expect(cleared.recurrence).toEqual({ freq: 'interval', everyMinutes: 240 });
  });

  it('mudar só o horário mantém o término; no término ou depois dele dá 422 e nada muda', async () => {
    const { body } = await create(ana, { recurrence: every6h });
    expect((await patch(body.id, { dueAt: future(120) })).json().recurrence.until).toBe(body.recurrence.until);
    const res = await patch(body.id, { title: 'Não salva', dueAt: body.recurrence.until });
    expect([res.statusCode, res.json().message]).toEqual([422, 'O término precisa ser depois do primeiro aviso.']);
    expect((await call(ana, 'GET', `/reminders/${body.id}`)).json().title).toBe('Dentista');
  });

  it('mudar o intervalo de um aviso enviado recalcula a próxima pendente', async () => {
    const s = await sentSeries();
    await patch(s.id, { recurrence: { freq: 'interval', everyMinutes: 240 } });
    const rows = await pending();
    expect(rows).toHaveLength(1);
    expect(rows[0].due_at.getTime()).toBe(s.due.getTime() + 4 * HOUR);
    expect(rows[0].notify_at).toEqual(rows[0].due_at);
    expect(rows[0].recurrence).toEqual({ freq: 'interval', everyMinutes: 240, until: s.until });
  });

  it('término antes da próxima pendente encerra a série', async () => {
    const s = await sentSeries({ freq: 'interval', everyMinutes: 1440 });
    await db.adminPool.query('update reminders set due_at = $2, notify_at = $2 where id = $1', [s.nextId, new Date(s.due.getTime() + 24 * HOUR)]);
    const res = await patch(s.id, { recurrence: { freq: 'interval', everyMinutes: 1440, end: { type: 'days', days: 1 } } });
    expect(res.statusCode).toBe(200);
    expect(await pending()).toEqual([]);
  });

  it.each([
    ['intervalo', { freq: 'interval', everyMinutes: 360 }],
    ['todo dia', { freq: 'daily' }],
  ])('estender uma série encerrada cria a próxima (%s)', async (_name, recurrence) => {
    const s = await sentSeries(recurrence);
    await db.adminPool.query('delete from reminders where id = $1', [s.nextId]);
    await patch(s.id, { recurrence: { ...recurrence, end: null } });
    const rows = await pending();
    expect(rows).toHaveLength(1);
    expect(rows[0].due_at.getTime()).toBeGreaterThan(Date.now());
  });

  it('reagendar um aviso enviado do intervalo não deixa duas pendentes', async () => {
    const s = await sentSeries();
    await patch(s.id, { dueAt: future(30) });
    expect((await pending()).map((r) => r.id)).toEqual([s.id]);
  });

  it('pôr uma faixa num aviso já enviado fora dela vale para o próximo', async () => {
    const s = await sentSeries();
    const local = DateTime.fromJSDate(s.due, { zone: 'America/Sao_Paulo' });
    const window = local.hour < 12 ? { start: '20:00', end: '22:00' } : { start: '02:00', end: '04:00' };
    expect((await patch(s.id, { recurrence: { freq: 'interval', everyMinutes: 60, window } })).statusCode).toBe(200);
    const [next] = await pending();
    expect(DateTime.fromJSDate(next.due_at, { zone: 'America/Sao_Paulo' }).toFormat('HH:mm')).toBe(window.start);
  });

  it('mudar só o término de um mensal do dia 31 não perde o dia fixado', async () => {
    const { body } = await create(ana, { recurrence: { freq: 'monthly' } });
    await db.adminPool.query(`update reminders set recurrence = jsonb_set(recurrence, '{anchorDay}', '31') where id = $1`, [body.id]);
    const res = await patch(body.id, { recurrence: { freq: 'monthly', end: { type: 'days', days: 90 } } });
    expect(res.json().recurrence).toMatchObject({ anchorDay: 31, until: expect.any(String) });
  });

  it('corrigir título e nota de um aviso enviado vale para os próximos, sem mudar horários', async () => {
    const s = await sentSeries();
    const before = await pending();
    await patch(s.id, { title: '1 comprimido', note: 'Com água' });
    expect((await call(ana, 'GET', `/reminders/${s.nextId}`)).json()).toMatchObject({ title: '1 comprimido', note: 'Com água' });
    expect(await pending()).toEqual(before);
    await patch(s.id, { note: null });
    expect((await call(ana, 'GET', `/reminders/${s.nextId}`)).json()).toMatchObject({ title: '1 comprimido', note: null });
  });

  it('concluir a próxima com a anterior adiada cria a seguinte; concluir a adiada não repete a já concluída', async () => {
    const s = await sentSeries();
    await call(ana, 'POST', `/reminders/${s.id}/snooze`, { minutes: 60 });
    await call(ana, 'POST', `/reminders/${s.nextId}/complete`);
    const following = s.due.getTime() + 12 * HOUR;
    expect((await pending()).map((r) => r.due_at.getTime())).toEqual([s.due.getTime(), following]);
    await call(ana, 'POST', `/reminders/${s.id}/complete`);
    expect((await pending()).map((r) => r.due_at.getTime())).toEqual([following]);
  });

  it('excluir o aviso enviado encerra a repetição', async () => {
    const s = await sentSeries();
    expect((await call(ana, 'DELETE', `/reminders/${s.id}`)).statusCode).toBe(204);
    expect(await pending()).toEqual([]);
  });

  it('excluir o próximo encerra a repetição: adiar e concluir o enviado não a recomeça', async () => {
    const s = await sentSeries();
    await call(ana, 'DELETE', `/reminders/${s.nextId}`);
    expect((await call(ana, 'GET', `/reminders/${s.id}`)).json()).toMatchObject({ status: 'sent', recurrence: null });
    await call(ana, 'POST', `/reminders/${s.id}/snooze`, { minutes: 10 });
    await call(ana, 'POST', `/reminders/${s.id}/complete`);
    expect(await pending()).toEqual([]);
  });

  it('excluir um item do histórico não encerra a série; excluir de outra pessoa dá 404 e nada muda', async () => {
    const s = await sentSeries();
    const before = await pending();
    expect((await call(bia, 'DELETE', `/reminders/${s.id}`)).statusCode).toBe(404);
    await call(ana, 'POST', `/reminders/${s.id}/complete`);
    expect((await call(ana, 'DELETE', `/reminders/${s.id}`)).statusCode).toBe(204);
    expect(await pending()).toEqual(before);
  });

  it('usuário B não altera a série de A', async () => {
    const s = await sentSeries();
    const before = await pending();
    expect((await patch(s.id, { recurrence: { freq: 'interval', everyMinutes: 60 } }, bia)).statusCode).toBe(404);
    expect(await pending()).toEqual(before);
  });
});

describe('série recorrente', () => {
  async function sentWithNext() {
    const { body } = await create(ana, { recurrence: { freq: 'daily' } });
    await db.adminPool.query("update reminders set status = 'sent', sent_at = now() where id = $1", [body.id]);
    await db.adminPool.query(
      `insert into reminders (user_id, series_id, title_enc, note_enc, due_at, timezone, recurrence, notify_at)
       select user_id, series_id, title_enc, note_enc, due_at + interval '1 day', timezone, recurrence, due_at + interval '1 day'
       from reminders where id = $1`,
      [body.id],
    );
    return body.id as string;
  }

  it('tirar a recorrência de uma ocorrência já enviada encerra a série: a próxima pendente some', async () => {
    const id = await sentWithNext();
    const res = await call(ana, 'PATCH', `/reminders/${id}`, { recurrence: null });
    expect(res.statusCode).toBe(200);
    expect((await db.adminPool.query("select 1 from reminders where status = 'pending'")).rowCount).toBe(0);
  });

  it('trocar a recorrência de uma ocorrência já enviada vale para a próxima da série', async () => {
    const id = await sentWithNext();
    await call(ana, 'PATCH', `/reminders/${id}`, { recurrence: { freq: 'weekly' } });
    const next = await db.adminPool.query("select recurrence from reminders where status = 'pending'");
    expect(next.rows).toHaveLength(1);
    expect(next.rows[0].recurrence.freq).toBe('weekly');
  });

  it('enviado, adiado e concluído: a série fica com uma única próxima ocorrência pendente', async () => {
    const { body } = await create(ana, { recurrence: { freq: 'daily' } });
    // O worker enviou: a linha vira sent e a de amanhã já existe como pending.
    await db.adminPool.query("update reminders set status = 'sent', sent_at = now() where id = $1", [body.id]);
    await db.adminPool.query(
      `insert into reminders (user_id, series_id, title_enc, note_enc, due_at, timezone, recurrence, notify_at)
       select user_id, series_id, title_enc, note_enc, due_at + interval '1 day', timezone, recurrence, due_at + interval '1 day'
       from reminders where id = $1`,
      [body.id],
    );
    expect((await call(ana, 'POST', `/reminders/${body.id}/snooze`, { minutes: 10 })).statusCode).toBe(200);
    expect((await call(ana, 'POST', `/reminders/${body.id}/complete`)).statusCode).toBe(200);
  
    const pending = await db.adminPool.query("select 1 from reminders where status = 'pending'");
    expect(pending.rowCount).toBe(1);
  });
});

describe('alterar, adiar e apagar', () => {
  it('PATCH altera título, limpa a nota com null e mantém o resto', async () => {
    const { body } = await create(ana, { note: 'antiga' });
    const res = await call(ana, 'PATCH', `/reminders/${body.id}`, { title: 'Novo título 🎯', note: null });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ title: 'Novo título 🎯', note: null, dueAt: body.dueAt });
  });

  it('PATCH com novo dueAt reagenda: volta a pending e zera o envio anterior', async () => {
    const { body } = await create(ana);
    await db.adminPool.query(
      `update reminders set status = 'failed', attempts = 6, failure_reason = 'delivery_failed' where id = $1`,
      [body.id],
    );
    const newDue = future(500);
    const res = await call(ana, 'PATCH', `/reminders/${body.id}`, { dueAt: newDue });
    expect(res.json()).toMatchObject({ status: 'pending', dueAt: newDue });
    const row = (await db.adminPool.query('select attempts, failure_reason, notify_at from reminders')).rows[0];
    expect(row.attempts).toBe(0);
    expect(row.failure_reason).toBeNull();
    expect(row.notify_at.toISOString()).toBe(newDue);
  });

  it('PATCH vazio, com dueAt no passado ou com título grande demais dá 422', async () => {
    const { body } = await create(ana);
    expect((await call(ana, 'PATCH', `/reminders/${body.id}`, {})).statusCode).toBe(422);
    expect((await call(ana, 'PATCH', `/reminders/${body.id}`, { dueAt: future(-10) })).statusCode).toBe(422);
    expect((await call(ana, 'PATCH', `/reminders/${body.id}`, { title: 'a'.repeat(201) })).statusCode).toBe(422);
  });

  it('snooze de 10 minutos define notify_at ≈ agora + 10 min e status pending', async () => {
    const { body } = await create(ana);
    await db.adminPool.query(`update reminders set status = 'sent', sent_at = now() where id = $1`, [body.id]);
    const before = Date.now();
    const res = await call(ana, 'POST', `/reminders/${body.id}/snooze`, { minutes: 10 });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('pending');
    const row = (await db.adminPool.query('select notify_at, sent_at, attempts from reminders')).rows[0];
    const delta = row.notify_at.getTime() - before;
    expect(delta).toBeGreaterThan(10 * 60_000 - 1_000);
    expect(delta).toBeLessThan(10 * 60_000 + 5_000);
    expect(row.sent_at).toBeNull();
    expect(row.attempts).toBe(0);
  });

  it('snooze fora de 1..1440 minutos dá 422; em lembrete concluído dá 409', async () => {
    const { body } = await create(ana);
    for (const minutes of [0, 1441, 1.5, '10']) {
      expect((await call(ana, 'POST', `/reminders/${body.id}/snooze`, { minutes })).statusCode).toBe(422);
    }
    expect((await call(ana, 'POST', `/reminders/${body.id}/snooze`, { minutes: 1440 })).statusCode).toBe(200);
    await call(ana, 'POST', `/reminders/${body.id}/complete`);
    expect((await call(ana, 'POST', `/reminders/${body.id}/snooze`, { minutes: 10 })).statusCode).toBe(409);
  });

  it('DELETE apaga o lembrete: 204 e depois 404', async () => {
    const { body } = await create(ana);
    expect((await call(ana, 'DELETE', `/reminders/${body.id}`)).statusCode).toBe(204);
    expect((await call(ana, 'GET', `/reminders/${body.id}`)).statusCode).toBe(404);
    expect((await call(ana, 'DELETE', `/reminders/${body.id}`)).statusCode).toBe(404);
  });
});

describe('histórico', () => {
  it('devolve os concluídos por cursor, 20 por página, do mais recente ao mais antigo', async () => {
    for (let i = 0; i < 25; i++) {
      const { body } = await create(ana, { title: `item ${i}`, dueAt: future(10 + i) });
      await call(ana, 'POST', `/reminders/${body.id}/complete`);
    }
    await create(ana, { title: 'ainda pendente' });

    const first = (await call(ana, 'GET', '/reminders?status=history')).json();
    expect(first.items).toHaveLength(20);
    expect(first.nextCursor).toEqual(expect.any(String));
    expect(first.items[0].title).toBe('item 24');

    const second = (await call(ana, 'GET', `/reminders?status=history&cursor=${encodeURIComponent(first.nextCursor)}`)).json();
    expect(second.items).toHaveLength(5);
    expect(second.nextCursor).toBeNull();

    const titles = [...first.items, ...second.items].map((r: { title: string }) => r.title);
    expect(new Set(titles).size).toBe(25);
    expect(titles).not.toContain('ainda pendente');
    expect(titles[24]).toBe('item 0');
  });

  it('respeita limit, recusa limit absurdo e cursor inválido', async () => {
    for (let i = 0; i < 3; i++) {
      const { body } = await create(ana, { dueAt: future(10 + i) });
      await call(ana, 'POST', `/reminders/${body.id}/complete`);
    }
    expect((await call(ana, 'GET', '/reminders?status=history&limit=2')).json().items).toHaveLength(2);
    expect((await call(ana, 'GET', '/reminders?status=history&limit=101')).statusCode).toBe(422);
    expect((await call(ana, 'GET', '/reminders?status=history&limit=0')).statusCode).toBe(422);
    expect((await call(ana, 'GET', '/reminders?status=history&cursor=lixo')).statusCode).toBe(422);
    expect((await call(ana, 'GET', '/reminders?status=qualquer')).statusCode).toBe(422);
  });
});

describe('log', () => {
  it('o log de requisição não contém o título nem a nota', async () => {
    const chunks: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(chunk.toString());
        cb();
      },
    });
    const logged = await buildApp({
      config: loadApiConfig(env),
      pool: db.appPool,
      redis: {} as Redis,
      limiter: allowAll,
      logStream: stream,
    });
    try {
      const res = await logged.inject({
        method: 'POST',
        url: '/reminders',
        payload: { ...base(), title: 'Titulo-Sigiloso-123', note: 'Nota-Sigilosa-456' },
        cookies: { access: ana.access, csrf: ana.csrf },
        headers: { 'x-csrf-token': ana.csrf },
      });
      expect(res.statusCode).toBe(201);
      await logged.inject({ method: 'GET', url: '/reminders?status=pending', cookies: { access: ana.access } });
    } finally {
      await logged.close();
    }
    const output = chunks.join('');
    expect(output.length).toBeGreaterThan(0);
    expect(output).not.toContain('Sigiloso');
    expect(output).not.toContain('Sigilosa');
    expect(output).not.toContain(ana.access);
  });
});

describe('POST /actions (ações da notificação, sem cookie e sem CSRF)', () => {
  const act = (token: string, action: string) =>
    app.inject({ method: 'POST', url: '/actions', payload: { token, action } });
  const tokenFor = (userId: string, reminderId: string, now = new Date()) =>
    signActionToken(env.JWT_SECRET, { userId, reminderId }, now);
  const dbRow = async (id: string) =>
    (await db.adminPool.query('select status, notify_at from reminders where id = $1', [id])).rows[0];

  it('adiar com token válido e sem cookies: 200, pending e aviso em cerca de 10 minutos', async () => {
    const { body } = await create(ana);
    await db.adminPool.query("update reminders set status = 'sent' where id = $1", [body.id]);
    const before = Date.now();
    const res = await act(tokenFor(ana.id, body.id), 'snooze');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: body.id, status: 'pending' });
    const row = await dbRow(body.id);
    expect(row.status).toBe('pending');
    expect(row.notify_at.getTime()).toBeGreaterThanOrEqual(before + 10 * 60_000 - 2000);
    expect(row.notify_at.getTime()).toBeLessThanOrEqual(Date.now() + 10 * 60_000 + 2000);
  });

  it('concluir com token válido: 200 e status done; repetir continua 200', async () => {
    const { body } = await create(ana);
    const token = tokenFor(ana.id, body.id);
    const first = await act(token, 'complete');
    expect(first.statusCode).toBe(200);
    expect(first.json().status).toBe('done');
    expect((await act(token, 'complete')).statusCode).toBe(200);
    expect((await dbRow(body.id)).status).toBe('done');
  });

  it('adiar um lembrete concluído dá 409', async () => {
    const { body } = await create(ana);
    await act(tokenFor(ana.id, body.id), 'complete');
    expect((await act(tokenFor(ana.id, body.id), 'snooze')).statusCode).toBe(409);
  });

  it('o token vale só para o lembrete dele; o de outro usuário não enxerga o lembrete (404)', async () => {
    const mine = (await create(ana)).body;
    const other = (await create(ana)).body;
    await act(tokenFor(ana.id, mine.id), 'complete');
    expect((await dbRow(other.id)).status).toBe('pending'); // o outro lembrete da Ana não mudou
    // token da Bia apontando para o lembrete da Ana
    const res = await act(tokenFor(bia.id, other.id), 'complete');
    expect(res.statusCode).toBe(404);
    expect((await dbRow(other.id)).status).toBe('pending');
  });

  it('token adulterado ou vencido dá 401 com a mensagem do app', async () => {
    const { body } = await create(ana);
    const good = tokenFor(ana.id, body.id);
    // Troca o primeiro caractere da assinatura: o último tem bits que o base64url ignora, e a troca poderia não mudar nada.
    const signature = good.lastIndexOf('.') + 1;
    const tampered = good.slice(0, signature) + (good[signature] === 'A' ? 'B' : 'A') + good.slice(signature + 1);
    const expired = tokenFor(ana.id, body.id, new Date(Date.now() - 25 * 60 * 60_000));
    for (const token of [tampered, expired, 'lixo']) {
      const res = await act(token, 'complete');
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ message: 'Ação expirada. Abra o lembra.' });
    }
    expect((await dbRow(body.id)).status).toBe('pending');
  });

  it('ação desconhecida dá 422', async () => {
    const { body } = await create(ana);
    expect((await act(tokenFor(ana.id, body.id), 'delete')).statusCode).toBe(422);
    expect((await dbRow(body.id)).status).toBe('pending');
  });

  it('um token de ação não autentica GET /me nem outras rotas, mesmo posto no cookie de acesso', async () => {
    const { body } = await create(ana);
    const token = tokenFor(ana.id, body.id);
    const me = await app.inject({ method: 'GET', url: '/me', cookies: { access: token } });
    expect(me.statusCode).toBe(401);
    const list = await app.inject({ method: 'GET', url: '/reminders?status=pending', cookies: { access: token } });
    expect(list.statusCode).toBe(401);
  });

  it('a resposta traz notifyAt (o front mostra Adiado até)', async () => {
    const { body } = await create(ana);
    const res = await act(tokenFor(ana.id, body.id), 'snooze');
    const notifyAt = new Date(res.json().notifyAt).getTime();
    expect(Math.abs(notifyAt - (Date.now() + 10 * 60_000))).toBeLessThan(3000);
  });
});
