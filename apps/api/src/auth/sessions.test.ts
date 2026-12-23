import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateDataKey } from '../crypto/field.js';
import { setupTestDb, type TestDb } from '../db/test-db.js';
import {
  InvalidAccessTokenError,
  InvalidRefreshError,
  issueSession,
  revokeFamilyByToken,
  rotateRefresh,
  verifyAccessToken,
} from './sessions.js';
import { registerUser } from './users.js';

let db: TestDb;
let userId: string;
const cfg = { jwtSecret: 'segredo-de-teste-com-mais-de-32-caracteres' };
const now = new Date('2026-12-14T12:00:00Z');
const plusSeconds = (d: Date, s: number) => new Date(d.getTime() + s * 1000);
const plusMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
const plusDays = (d: Date, n: number) => plusMinutes(d, n * 24 * 60);
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

beforeAll(async () => {
  db = await setupTestDb();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.adminPool.query('truncate users cascade');
  ({ id: userId } = await registerUser(db.appPool, generateDataKey(), {
    email: 'ana@exemplo.com',
    password: 'Senha-bem-longa-1',
    timezone: 'UTC',
  }));
});

describe('issueSession', () => {
  it('devolve access, refresh e csrf diferentes entre si', async () => {
    const s = await issueSession(db.appPool, cfg, userId, now);
    expect(new Set([s.access, s.refresh, s.csrf]).size).toBe(3);
  });

  it('o banco guarda só o hash do refresh, nunca o token em claro', async () => {
    const s = await issueSession(db.appPool, cfg, userId, now);
    const rows = await db.adminPool.query('select token_hash from refresh_tokens');
    expect(rows.rows).toEqual([{ token_hash: sha256(s.refresh) }]);
    expect(JSON.stringify(rows.rows)).not.toContain(s.refresh);
  });

  it('o refresh vale 30 dias', async () => {
    await issueSession(db.appPool, cfg, userId, now);
    const r = await db.adminPool.query('select expires_at from refresh_tokens');
    expect(r.rows[0].expires_at.toISOString()).toBe('2027-01-13T12:00:00.000Z');
  });
});

describe('verifyAccessToken', () => {
  it('devolve o id do usuário de um token válido', async () => {
    const s = await issueSession(db.appPool, cfg, userId, now);
    expect(verifyAccessToken(cfg, s.access, plusMinutes(now, 14))).toBe(userId);
  });

  it('recusa token expirado (16 minutos), adulterado e assinado com outro segredo', async () => {
    const s = await issueSession(db.appPool, cfg, userId, now);
    expect(() => verifyAccessToken(cfg, s.access, plusMinutes(now, 16))).toThrow(InvalidAccessTokenError);
    const adulterado = s.access.slice(0, -2) + (s.access.endsWith('aa') ? 'bb' : 'aa');
    expect(() => verifyAccessToken(cfg, adulterado, now)).toThrow(InvalidAccessTokenError);
    expect(() => verifyAccessToken({ jwtSecret: 'x'.repeat(40) }, s.access, now)).toThrow(
      InvalidAccessTokenError,
    );
    expect(() => verifyAccessToken(cfg, 'isto.nao.e-um-jwt', now)).toThrow(InvalidAccessTokenError);
  });
});

describe('rotateRefresh', () => {
  it('a mesma troca repetida logo em seguida (duas abas, resposta perdida) não derruba a sessão', async () => {
    const s1 = await issueSession(db.appPool, cfg, userId, now);
    const a = await rotateRefresh(db.appPool, cfg, s1.refresh, now);
    const b = await rotateRefresh(db.appPool, cfg, s1.refresh, plusSeconds(now, 5));
    expect(b.tokens.refresh).not.toBe(a.tokens.refresh);
    // As duas sessões continuam válidas, e a família não foi revogada.
    await expect(rotateRefresh(db.appPool, cfg, a.tokens.refresh, plusSeconds(now, 6))).resolves.toBeTruthy();
    await expect(rotateRefresh(db.appPool, cfg, b.tokens.refresh, plusSeconds(now, 7))).resolves.toBeTruthy();
  });

  it('depois da janela de tolerância o mesmo reuso é tratado como roubo', async () => {
    const s1 = await issueSession(db.appPool, cfg, userId, now);
    const a = await rotateRefresh(db.appPool, cfg, s1.refresh, now);
    const reuse = await rotateRefresh(db.appPool, cfg, s1.refresh, plusSeconds(now, 60)).catch((e) => e);
    expect(reuse.reuseDetected).toBe(true);
    await expect(rotateRefresh(db.appPool, cfg, a.tokens.refresh, plusSeconds(now, 61))).rejects.toBeInstanceOf(
      InvalidRefreshError,
    );
  });

  it('o sucessor já usado fecha a tolerância: reaproveitar o antigo depois disso é roubo', async () => {
    const s1 = await issueSession(db.appPool, cfg, userId, now);
    const a = await rotateRefresh(db.appPool, cfg, s1.refresh, now);
    await rotateRefresh(db.appPool, cfg, a.tokens.refresh, plusSeconds(now, 2)); // o cliente seguiu em frente
    const reuse = await rotateRefresh(db.appPool, cfg, s1.refresh, plusSeconds(now, 4)).catch((e) => e);
    expect(reuse.reuseDetected).toBe(true);
  });

  it('troca um refresh válido por um novo e devolve o usuário', async () => {
    const s1 = await issueSession(db.appPool, cfg, userId, now);
    const r = await rotateRefresh(db.appPool, cfg, s1.refresh, plusMinutes(now, 20));
    expect(r.userId).toBe(userId);
    expect(r.tokens.refresh).not.toBe(s1.refresh);
    expect(verifyAccessToken(cfg, r.tokens.access, plusMinutes(now, 20))).toBe(userId);
  });

  it('reaproveitar um refresh já trocado revoga toda a família', async () => {
    const s1 = await issueSession(db.appPool, cfg, userId, now);
    const s2 = await rotateRefresh(db.appPool, cfg, s1.refresh, now);
    const later = plusMinutes(now, 5); // fora da janela de tolerância
    const reuse = await rotateRefresh(db.appPool, cfg, s1.refresh, later).catch((e) => e);
    expect(reuse).toBeInstanceOf(InvalidRefreshError);
    expect(reuse.reuseDetected).toBe(true);
    await expect(rotateRefresh(db.appPool, cfg, s2.tokens.refresh, later)).rejects.toBeInstanceOf(
      InvalidRefreshError,
    );
  });

  it('o erro de reuso informa de quem é a sessão; token desconhecido não informa ninguém', async () => {
    const s1 = await issueSession(db.appPool, cfg, userId, now);
    await rotateRefresh(db.appPool, cfg, s1.refresh, now);
    const reuse = await rotateRefresh(db.appPool, cfg, s1.refresh, plusMinutes(now, 5)).catch((e) => e);
    expect(reuse.userId).toBe(userId);
    const unknown = await rotateRefresh(db.appPool, cfg, 'qualquer-coisa', now).catch((e) => e);
    expect(unknown.userId).toBeUndefined();
  });

  it('refresh expirado (31 dias) é recusado, sem acusar reuso', async () => {
    const s = await issueSession(db.appPool, cfg, userId, now);
    const err = await rotateRefresh(db.appPool, cfg, s.refresh, plusDays(now, 31)).catch((e) => e);
    expect(err).toBeInstanceOf(InvalidRefreshError);
    expect(err.reuseDetected).toBe(false);
  });

  it('token desconhecido é recusado', async () => {
    await expect(rotateRefresh(db.appPool, cfg, 'qualquer-coisa', now)).rejects.toBeInstanceOf(
      InvalidRefreshError,
    );
  });

  it('famílias diferentes não se afetam', async () => {
    const outra = await issueSession(db.appPool, cfg, userId, now);
    const s1 = await issueSession(db.appPool, cfg, userId, now);
    const s2 = await rotateRefresh(db.appPool, cfg, s1.refresh, now);
    await rotateRefresh(db.appPool, cfg, s1.refresh, plusMinutes(now, 5)).catch(() => undefined);
    expect(s2.tokens.refresh).toBeTruthy();
    await expect(rotateRefresh(db.appPool, cfg, outra.refresh, now)).resolves.toHaveProperty('userId');
  });
});

describe('revokeFamilyByToken', () => {
  it('depois do logout o refresh (e o que ele gerou) deixa de funcionar', async () => {
    const s1 = await issueSession(db.appPool, cfg, userId, now);
    const s2 = await rotateRefresh(db.appPool, cfg, s1.refresh, now);
    await revokeFamilyByToken(db.appPool, s2.tokens.refresh);
    await expect(rotateRefresh(db.appPool, cfg, s2.tokens.refresh, now)).rejects.toBeInstanceOf(
      InvalidRefreshError,
    );
  });

  it('token desconhecido não dá erro', async () => {
    await expect(revokeFamilyByToken(db.appPool, 'nao-existe')).resolves.toBeUndefined();
  });
});
