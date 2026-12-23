import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateDataKey, unwrapKey } from '../crypto/field.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import {
  authenticate,
  EmailTakenError,
  InvalidCredentialsError,
  InvalidTimezoneError,
  normalizeEmail,
  registerUser,
  WeakPasswordError,
} from './users.js';
import { hashPassword, verifyPassword } from './passwords.js';

let db: TestDb;
const master = generateDataKey();
const now = new Date('2026-12-14T12:00:00Z');
const plusMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

const valid = { email: 'ana@exemplo.com', password: 'Senha-bem-longa-1', timezone: 'America/Sao_Paulo' };
const good = { email: valid.email, password: valid.password };
const bad = { email: valid.email, password: 'senha-errada-123' };

beforeAll(async () => {
  db = await setupTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.adminPool.query('truncate users cascade');
});

describe('senhas', () => {
  it('hashPassword gera argon2id e verifyPassword confere', async () => {
    const hash = await hashPassword('uma-senha-qualquer');
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(hash, 'uma-senha-qualquer')).toBe(true);
    expect(await verifyPassword(hash, 'outra-senha')).toBe(false);
  });

  it('verifyPassword devolve false para um hash malformado, sem lançar', async () => {
    expect(await verifyPassword('isto-nao-e-um-hash', 'x')).toBe(false);
  });
});

describe('registerUser', () => {
  it('guarda hash argon2id e uma chave de dados envelopada', async () => {
    const { id } = await registerUser(db.appPool, master, valid);
    const row = (
      await db.adminPool.query('select password_hash, data_key_enc from users where id = $1', [id])
    ).rows[0];
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    expect(row.password_hash).not.toContain(valid.password);
    expect(unwrapKey(master, row.data_key_enc)).toHaveLength(32);
  });

  it('" Ana@X.com" e "ana@x.com" são a mesma conta', async () => {
    await registerUser(db.appPool, master, { ...valid, email: ' Ana@X.com' });
    await expect(
      registerUser(db.appPool, master, { ...valid, email: 'ana@x.com' }),
    ).rejects.toBeInstanceOf(EmailTakenError);
    const count = await db.adminPool.query('select count(*)::int as n from users');
    expect(count.rows[0].n).toBe(1);
  });

  it('recusa senha com 9 caracteres e fuso inexistente', async () => {
    await expect(
      registerUser(db.appPool, master, { ...valid, password: 'Senha-lo1' }),
    ).rejects.toBeInstanceOf(WeakPasswordError);
    await expect(
      registerUser(db.appPool, master, { ...valid, timezone: 'Marte/Olimpo' }),
    ).rejects.toBeInstanceOf(InvalidTimezoneError);
  });

  it('aceita senha com exatamente 10 caracteres', async () => {
    await expect(
      registerUser(db.appPool, master, { ...valid, password: 'Senha-lon1' }),
    ).resolves.toHaveProperty('id');
  });

  it('normalizeEmail tira espaços e passa para minúsculas', () => {
    expect(normalizeEmail('  Ana@X.COM ')).toBe('ana@x.com');
  });
});

describe('authenticate', () => {
  beforeEach(async () => {
    await registerUser(db.appPool, master, valid);
  });

  it('com as credenciais certas devolve o id do usuário (e-mail sem diferenciar caixa)', async () => {
    const r = await authenticate(db.appPool, { email: ' ANA@exemplo.com', password: valid.password }, now);
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('e-mail desconhecido e senha errada dão o mesmo erro', async () => {
    const a = await authenticate(db.appPool, { email: 'x@x.com', password: 'qualquer-coisa-1' }, now).catch((e) => e);
    const b = await authenticate(db.appPool, bad, now).catch((e) => e);
    expect(a).toBeInstanceOf(InvalidCredentialsError);
    expect(b).toBeInstanceOf(InvalidCredentialsError);
    expect(b.message).toBe(a.message);
  });

  it('5 falhas bloqueiam; mesmo a senha certa é recusada até passar 15 minutos', async () => {
    for (let i = 0; i < 5; i++) await authenticate(db.appPool, bad, now).catch(() => undefined);
    await expect(authenticate(db.appPool, good, now)).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(authenticate(db.appPool, good, plusMinutes(now, 14))).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
    await expect(authenticate(db.appPool, good, plusMinutes(now, 16))).resolves.toHaveProperty('id');
  });

  it('o erro informa o motivo, o usuário e qual falha bloqueou a conta, sem mudar a mensagem pública', async () => {
    const unknown = await authenticate(db.appPool, { email: 'x@x.com', password: 'qualquer-coisa-1' }, now).catch((e) => e);
    expect(unknown.failure).toEqual({ reason: 'unknown_email' });

    const flags: unknown[] = [];
    let userId = '';
    for (let i = 0; i < 5; i++) {
      const err = await authenticate(db.appPool, bad, now).catch((e) => e);
      expect(err.failure.reason).toBe('wrong_password');
      userId = err.failure.userId;
      flags.push(err.failure.justLocked);
    }
    expect(userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(flags).toEqual([false, false, false, false, true]);

    const locked = await authenticate(db.appPool, good, now).catch((e) => e);
    expect(locked.failure).toEqual({ reason: 'locked', userId });
    expect(locked.message).toBe(unknown.message);
  });

  it('4 falhas não bloqueiam', async () => {
    for (let i = 0; i < 4; i++) await authenticate(db.appPool, bad, now).catch(() => undefined);
    await expect(authenticate(db.appPool, good, now)).resolves.toHaveProperty('id');
  });

  it('sucesso zera o contador de falhas', async () => {
    for (let i = 0; i < 4; i++) await authenticate(db.appPool, bad, now).catch(() => undefined);
    await authenticate(db.appPool, good, now);
    for (let i = 0; i < 4; i++) await authenticate(db.appPool, bad, now).catch(() => undefined);
    await expect(authenticate(db.appPool, good, now)).resolves.toHaveProperty('id');
  });

  it('depois que o bloqueio expira, uma única falha não bloqueia de novo', async () => {
    for (let i = 0; i < 5; i++) await authenticate(db.appPool, bad, now).catch(() => undefined);
    const later = plusMinutes(now, 16);
    await authenticate(db.appPool, bad, later).catch(() => undefined);
    await expect(authenticate(db.appPool, good, later)).resolves.toHaveProperty('id');
  });
});
