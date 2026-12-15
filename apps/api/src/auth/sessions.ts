import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createSigner, createVerifier } from 'fast-jwt';
import type { Pool } from 'pg';
import { withTx } from '../db/pool.js';

export const ACCESS_TTL_MINUTES = 15;
export const REFRESH_TTL_DAYS = 30;
/** Tolerância a pedidos de refresh simultâneos (duas abas) ou repetidos por resposta perdida. */
export const REFRESH_REUSE_GRACE_MS = 20_000;

export type SessionConfig = { jwtSecret: string };
export type SessionTokens = { access: string; refresh: string; csrf: string };

export class InvalidAccessTokenError extends Error {
  constructor() {
    super('Token de acesso inválido ou expirado.');
  }
}

export class InvalidRefreshError extends Error {
  constructor(
    readonly reuseDetected: boolean,
    /** Dono da sessão, quando o token é conhecido (para a auditoria). */
    readonly userId?: string,
  ) {
    super('Sessão inválida ou expirada.');
  }
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const randomToken = () => randomBytes(32).toString('base64url');

function signAccess(cfg: SessionConfig, userId: string, now: Date): string {
  const sign = createSigner({
    key: cfg.jwtSecret,
    algorithm: 'HS256',
    expiresIn: ACCESS_TTL_MINUTES * 60_000,
    clockTimestamp: now.getTime(),
  });
  return sign({ sub: userId });
}

export function verifyAccessToken(cfg: SessionConfig, token: string, now: Date): string {
  try {
    const verify = createVerifier({
      key: cfg.jwtSecret,
      algorithms: ['HS256'],
      clockTimestamp: now.getTime(),
    });
    const payload = verify(token) as { sub?: unknown };
    if (typeof payload.sub !== 'string') throw new Error('sub ausente');
    return payload.sub;
  } catch {
    throw new InvalidAccessTokenError();
  }
}

type Queryable = Pick<Pool, 'query'>;

async function insertRefresh(
  db: Queryable,
  userId: string,
  familyId: string,
  now: Date,
): Promise<{ id: string; refresh: string }> {
  const refresh = randomToken();
  const expiresAt = new Date(now.getTime() + REFRESH_TTL_DAYS * 24 * 60 * 60_000);
  const r = await db.query<{ id: string }>(
    `insert into refresh_tokens (user_id, family_id, token_hash, expires_at)
     values ($1, $2, $3, $4) returning id`,
    [userId, familyId, sha256(refresh), expiresAt],
  );
  return { id: r.rows[0]!.id, refresh };
}

/** Abre uma sessão nova (uma "família" de refresh tokens). Só o hash do refresh vai para o banco. */
export async function issueSession(
  pool: Pool,
  cfg: SessionConfig,
  userId: string,
  now: Date,
): Promise<SessionTokens> {
  const { refresh } = await insertRefresh(pool, userId, randomUUID(), now);
  return { access: signAccess(cfg, userId, now), refresh, csrf: randomToken() };
}

type RefreshRow = {
  id: string;
  user_id: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_by: string | null;
};

/**
 * Troca um refresh token por um novo (rotação). Reaproveitar um token já trocado indica roubo:
 * a família inteira é revogada, e o erro sinaliza `reuseDetected`.
 */
export async function rotateRefresh(
  pool: Pool,
  cfg: SessionConfig,
  token: string,
  now: Date,
): Promise<{ userId: string; tokens: SessionTokens }> {
  type Outcome = { userId: string; refresh: string } | { error: InvalidRefreshError };

  const outcome = await withTx<Outcome>(pool, async (client) => {
    const found = await client.query<RefreshRow>(
      `select id, user_id, family_id, expires_at, revoked_at, replaced_by
       from refresh_tokens where token_hash = $1 for update`,
      [sha256(token)],
    );
    const row = found.rows[0];
    if (!row) return { error: new InvalidRefreshError(false) };

    if (row.revoked_at) {
      // Troca repetida logo depois da primeira, com o sucessor ainda sem uso: não é roubo, é corrida
      // entre abas ou resposta perdida. Emite outro refresh na mesma família em vez de derrubá-la.
      if (row.replaced_by && now.getTime() - row.revoked_at.getTime() <= REFRESH_REUSE_GRACE_MS) {
        const successor = await client.query<{ revoked_at: Date | null }>(
          'select revoked_at from refresh_tokens where id = $1 for update',
          [row.replaced_by],
        );
        if (successor.rows[0] && successor.rows[0].revoked_at === null) {
          const sibling = await insertRefresh(client, row.user_id, row.family_id, now);
          return { userId: row.user_id, refresh: sibling.refresh };
        }
      }
      await client.query(
        'update refresh_tokens set revoked_at = $2 where family_id = $1 and revoked_at is null',
        [row.family_id, now],
      );
      return { error: new InvalidRefreshError(true, row.user_id) };
    }
    if (row.expires_at <= now) return { error: new InvalidRefreshError(false) };

    const next = await insertRefresh(client, row.user_id, row.family_id, now);
    await client.query('update refresh_tokens set revoked_at = $2, replaced_by = $3 where id = $1', [
      row.id,
      now,
      next.id,
    ]);
    return { userId: row.user_id, refresh: next.refresh };
  });

  // O erro sai depois do COMMIT: a revogação da família precisa ficar gravada.
  if ('error' in outcome) throw outcome.error;

  return {
    userId: outcome.userId,
    tokens: {
      access: signAccess(cfg, outcome.userId, now),
      refresh: outcome.refresh,
      csrf: randomToken(),
    },
  };
}

/**
 * Logout: revoga a família do refresh token. Token desconhecido não é erro. Devolve o dono do token
 * (mesmo já revogado), para o logout poder desassociar o aparelho dele.
 */
export async function revokeFamilyByToken(pool: Pool, token: string): Promise<string | undefined> {
  const owner = await pool.query<{ user_id: string }>('select user_id from refresh_tokens where token_hash = $1', [
    sha256(token),
  ]);
  await pool.query(
    `update refresh_tokens set revoked_at = now()
     where revoked_at is null
       and family_id = (select family_id from refresh_tokens where token_hash = $1)`,
    [sha256(token)],
  );
  return owner.rows[0]?.user_id;
}
