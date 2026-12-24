-- Roda depois de cada backup enviado: o que sai daqui ainda existe na cópia.
BEGIN;
DELETE FROM refresh_tokens WHERE expires_at < now() - interval '7 days';
DELETE FROM audit_log WHERE created_at < now() - interval '90 days';
COMMIT;
