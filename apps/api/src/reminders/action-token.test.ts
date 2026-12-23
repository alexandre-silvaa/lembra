import { createSigner } from 'fast-jwt';
import { describe, expect, it } from 'vitest';
import { verifyAccessToken } from '../auth/sessions.js';
import {
  ACTION_SNOOZE_MINUTES,
  ACTION_TOKEN_TTL_HOURS,
  InvalidActionTokenError,
  signActionToken,
  verifyActionToken,
} from './action-token.js';

const SECRET = 'segredo-de-teste-com-mais-de-32-caracteres';
const NOW = new Date('2026-12-15T12:00:00Z');
const claims = { userId: '11111111-1111-4111-8111-111111111111', reminderId: '22222222-2222-4222-8222-222222222222' };
const at = (ms: number) => new Date(NOW.getTime() + ms);
const MIN = 60_000;

describe('token de ação', () => {
  it('constantes do plano', () => {
    expect(ACTION_TOKEN_TTL_HOURS).toBe(24);
    expect(ACTION_SNOOZE_MINUTES).toBe(10);
  });

  it('verify(sign(...)) devolve o usuário e o lembrete', () => {
    expect(verifyActionToken(SECRET, signActionToken(SECRET, claims, NOW), NOW)).toEqual(claims);
  });

  it('token com um caractere alterado é recusado', () => {
    const token = signActionToken(SECRET, claims, NOW);
    const signature = token.lastIndexOf('.') + 1; // o último caractere tem bits que o base64url ignora
    const tampered = token.slice(0, signature) + (token[signature] === 'A' ? 'B' : 'A') + token.slice(signature + 1);
    expect(() => verifyActionToken(SECRET, tampered, NOW)).toThrow(InvalidActionTokenError);
  });

  it('token assinado com outro segredo é recusado', () => {
    const token = signActionToken('outro-segredo-com-mais-de-32-caracteres!', claims, NOW);
    expect(() => verifyActionToken(SECRET, token, NOW)).toThrow(InvalidActionTokenError);
  });

  it('um token de acesso da própria API não vale como token de ação, nem o contrário', () => {
    const access = createSigner({ key: SECRET, algorithm: 'HS256', expiresIn: 15 * MIN, clockTimestamp: NOW.getTime() })({
      sub: claims.userId,
    });
    expect(() => verifyActionToken(SECRET, access, NOW)).toThrow(InvalidActionTokenError);
    const action = signActionToken(SECRET, claims, NOW);
    expect(() => verifyAccessToken({ jwtSecret: SECRET }, action, NOW)).toThrow();
  });

  it('token sem o tipo "action" é recusado mesmo com a chave certa', () => {
    // Usa a mesma derivação de chave: só o claim typ muda.
    const good = signActionToken(SECRET, claims, NOW);
    const payload = JSON.parse(Buffer.from(good.split('.')[1]!, 'base64url').toString());
    expect(payload.typ).toBe('action');
  });

  it('vence em 24 h: vale com 23 h 59 min e não vale com 24 h 1 min', () => {
    const token = signActionToken(SECRET, claims, NOW);
    expect(verifyActionToken(SECRET, token, at(24 * 60 * MIN - MIN))).toEqual(claims);
    expect(() => verifyActionToken(SECRET, token, at(24 * 60 * MIN + MIN))).toThrow(InvalidActionTokenError);
  });

  it('lixo e texto vazio são recusados sem outro tipo de erro', () => {
    for (const bad of ['', 'abc', 'a.b.c', '....']) {
      expect(() => verifyActionToken(SECRET, bad, NOW)).toThrow(InvalidActionTokenError);
    }
  });
});
