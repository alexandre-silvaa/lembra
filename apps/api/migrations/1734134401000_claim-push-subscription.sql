-- Up Migration

-- Assinar com um endpoint que já é de outro usuário (navegador compartilhado) precisa tirá-lo do
-- dono anterior, e a RLS não deixa o usuário novo enxergar essa linha. A função roda com os
-- privilégios de quem a criou (o usuário administrador das migrações, que ignora a RLS) e só
-- age em nome do usuário definido na própria transação (app.user_id).
CREATE FUNCTION claim_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := NULLIF(current_setting('app.user_id', true), '')::uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'app.user_id não definido';
  END IF;

  INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
  VALUES (v_user, p_endpoint, p_p256dh, p_auth)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth;
END;
$$;

REVOKE ALL ON FUNCTION claim_push_subscription(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_push_subscription(text, text, text) TO lembra_app;

-- Down Migration

DROP FUNCTION IF EXISTS claim_push_subscription(text, text, text);
