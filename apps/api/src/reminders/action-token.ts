import { createHmac } from 'node:crypto';
import { createSigner, createVerifier } from 'fast-jwt';

export const ACTION_TOKEN_TTL_HOURS = 24;
/** Quanto o botão "Adiar 10 min" da notificação adia. */
export const ACTION_SNOOZE_MINUTES = 10;

export type ActionClaims = { userId: string; reminderId: string };

export class InvalidActionTokenError extends Error {
  constructor() {
    super('Token de ação inválido ou expirado.');
  }
}

/** Chave própria das ações, derivada do segredo da sessão: um token de acesso não vale aqui, nem o contrário. */
const actionKey = (jwtSecret: string): Buffer => createHmac('sha256', jwtSecret).update('lembra-action-v1').digest();

/**
 * Token curto que vai no push (cifrado até o navegador) e autoriza só "adiar" e "concluir" naquele lembrete.
 * O service worker não tem cookie nem CSRF com o app fechado.
 */
export function signActionToken(jwtSecret: string, claims: ActionClaims, now: Date): string {
  const sign = createSigner({
    key: actionKey(jwtSecret),
    algorithm: 'HS256',
    expiresIn: ACTION_TOKEN_TTL_HOURS * 60 * 60_000,
    clockTimestamp: now.getTime(),
  });
  return sign({ sub: claims.userId, rid: claims.reminderId, typ: 'action' });
}

export function verifyActionToken(jwtSecret: string, token: string, now: Date): ActionClaims {
  try {
    const verify = createVerifier({
      key: actionKey(jwtSecret),
      algorithms: ['HS256'],
      clockTimestamp: now.getTime(),
    });
    const payload = verify(token) as { sub?: unknown; rid?: unknown; typ?: unknown };
    if (payload.typ !== 'action' || typeof payload.sub !== 'string' || typeof payload.rid !== 'string') {
      throw new Error('claims inválidas');
    }
    return { userId: payload.sub, reminderId: payload.rid };
  } catch {
    throw new InvalidActionTokenError();
  }
}
