import { IANAZone } from 'luxon';
import type { Pool } from 'pg';
import { generateDataKey, wrapKey } from '../crypto/field.js';
import { hashPassword, verifyPassword } from './passwords.js';

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

export class EmailTakenError extends Error {
  constructor() {
    super('Já existe uma conta com este e-mail.');
  }
}

export class WeakPasswordError extends Error {
  constructor() {
    super(
      `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres, com maiúscula, minúscula, número e caractere especial.`,
    );
  }
}

export class InvalidTimezoneError extends Error {
  constructor() {
    super('Fuso horário inválido.');
  }
}

export type CredentialFailure = {
  reason: 'unknown_email' | 'wrong_password' | 'locked';
  userId?: string;
  /** Esta falha foi a que bloqueou a conta. */
  justLocked?: boolean;
};

/**
 * Mesma mensagem para e-mail desconhecido, senha errada e conta bloqueada. O motivo fica só em
 * `failure`, para a auditoria; nunca vai na resposta.
 */
export class InvalidCredentialsError extends Error {
  constructor(readonly failure: CredentialFailure) {
    super('E-mail ou senha incorretos.');
  }
}

export type RegisterInput = { email: string; password: string; timezone: string };
export type LoginInput = { email: string; password: string };

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** As mesmas regras do cadastro no front. Só vale para senhas novas: o login não confere a força. */
export const isStrongPassword = (password: string): boolean =>
  [...password].length >= MIN_PASSWORD_LENGTH &&
  [/\p{Lu}/u, /\p{Ll}/u, /\p{Nd}/u, /[^\p{L}\p{N}\s]/u].every((rule) => rule.test(password));

export async function registerUser(
  pool: Pool,
  masterKey: Buffer,
  input: RegisterInput,
): Promise<{ id: string }> {
  if (!isStrongPassword(input.password)) throw new WeakPasswordError();
  if (!IANAZone.isValidZone(input.timezone)) throw new InvalidTimezoneError();

  const passwordHash = await hashPassword(input.password);
  const dataKeyEnc = wrapKey(masterKey, generateDataKey());

  try {
    const r = await pool.query<{ id: string }>(
      `insert into users (email, password_hash, data_key_enc, timezone)
       values ($1, $2, $3, $4) returning id`,
      [normalizeEmail(input.email), passwordHash, dataKeyEnc, input.timezone],
    );
    return { id: r.rows[0]!.id };
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw new EmailTakenError();
    throw err;
  }
}

// Hash descartável: gasta o mesmo tempo quando o e-mail não existe, para não revelar quem tem conta.
let dummyHash: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword('senha-descartavel-para-igualar-o-tempo');
  return dummyHash;
}

type UserRow = {
  id: string;
  password_hash: string;
  locked_until: Date | null;
};

export async function authenticate(
  pool: Pool,
  input: LoginInput,
  now: Date,
): Promise<{ id: string }> {
  const email = normalizeEmail(input.email);

  // Bloqueio que já expirou: zera o contador, para uma única falha nova não bloquear de novo.
  await pool.query(
    `update users set failed_attempts = 0, locked_until = null
     where email = $1 and locked_until is not null and locked_until <= $2`,
    [email, now],
  );

  const found = await pool.query<UserRow>(
    'select id, password_hash, locked_until from users where email = $1',
    [email],
  );
  const user = found.rows[0];

  if (!user) {
    await verifyPassword(await getDummyHash(), input.password);
    throw new InvalidCredentialsError({ reason: 'unknown_email' });
  }

  const ok = await verifyPassword(user.password_hash, input.password);

  if (user.locked_until && user.locked_until > now) {
    throw new InvalidCredentialsError({ reason: 'locked', userId: user.id }); // nem a senha certa entra
  }

  if (!ok) {
    const lockUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000);
    const updated = await pool.query<{ failed_attempts: number }>(
      `update users
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= $2 then $3::timestamptz else locked_until end
       where id = $1
       returning failed_attempts`,
      [user.id, MAX_FAILED_ATTEMPTS, lockUntil],
    );
    throw new InvalidCredentialsError({
      reason: 'wrong_password',
      userId: user.id,
      justLocked: updated.rows[0]?.failed_attempts === MAX_FAILED_ATTEMPTS,
    });
  }

  await pool.query('update users set failed_attempts = 0, locked_until = null where id = $1', [user.id]);
  return { id: user.id };
}
