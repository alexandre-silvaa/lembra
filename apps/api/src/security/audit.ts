import type { Pool } from 'pg';

export type AuditEvent =
  | 'register'
  | 'login_success'
  | 'login_failure'
  | 'account_locked'
  | 'logout'
  | 'refresh_reuse_detected'
  | 'rate_limited';

export type AuditInput = {
  event: AuditEvent;
  userId?: string | undefined;
  ip?: string | undefined;
  meta?: Record<string, string | number | boolean>;
};

export type AuditFn = (e: AuditInput) => Promise<void>;

// Defesa em profundidade além do tipo: chave com nome de segredo nunca chega ao banco.
const SENSITIVE_KEY = /pass|senha|e-?mail|token|secret|cookie|authorization|title|titulo|note|nota|key/i;

/**
 * Grava um evento de segurança. Nunca lança: uma falha de auditoria não pode derrubar o login
 * nem o bloqueio de uma requisição; o erro vai para o stderr sem dados do evento.
 */
export async function recordAudit(pool: Pool, e: AuditInput): Promise<void> {
  try {
    const meta = Object.fromEntries(Object.entries(e.meta ?? {}).filter(([key]) => !SENSITIVE_KEY.test(key)));
    await pool.query('insert into audit_log (user_id, event, ip, meta) values ($1, $2, $3, $4::jsonb)', [
      e.userId ?? null,
      e.event,
      e.ip ?? null,
      JSON.stringify(meta),
    ]);
  } catch (err) {
    const reason = err instanceof Error ? err.name : 'desconhecido';
    process.stderr.write(`${JSON.stringify({ level: 'error', msg: 'falha ao gravar auditoria', event: e.event, reason })}\n`);
  }
}
