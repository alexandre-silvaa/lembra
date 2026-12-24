#!/usr/bin/env bash
# Cria os segredos do lembra, uma vez só. Nunca mostra um valor na tela.
#   gerar-segredos.sh <domínio> <e-mail de contato para os serviços de push>
set -euo pipefail

DADOS=${LEMBRA_DADOS:-/srv/lembra}
AQUI=$(cd "$(dirname "$0")/.." && pwd)

erro() { echo "$1" >&2; exit 2; }

[ $# -eq 2 ] || erro 'Uso: gerar-segredos.sh <domínio> <e-mail>'
[[ $1 =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]([a-z0-9-]*[a-z0-9])$ ]] || erro 'Domínio inválido. Exemplo: lembra.exemplo.com'
[[ $2 =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || erro 'E-mail inválido.'
[ -d "$DADOS" ] || erro "A pasta $DADOS não existe."
for item in segredos config site.caddy; do
  # Uma MASTER_KEY nova tornaria ilegíveis os lembretes já gravados.
  [ ! -e "$DADOS/$item" ] || erro "$DADOS/$item já existe. Nada foi alterado."
done

umask 077
NOVO=$(mktemp -d "$DADOS/.novo.XXXXXX")
trap 'rm -rf "$NOVO"' EXIT
mkdir "$NOVO/segredos"

base64url() { base64 -w0 | tr '+/' '-_' | tr -d '='; }

senha_admin=$(openssl rand -hex 32)
senha_app=$(openssl rand -hex 32)
senha_worker=$(openssl rand -hex 32)
chave_mestra=$(openssl rand -base64 32)
jwt=$(openssl rand -hex 32)

# Par de chaves do push (P-256). No formato DER, a chave privada são os 32 bytes depois do 7º, e a
# pública, os últimos 65.
openssl ecparam -name prime256v1 -genkey -noout -outform DER -out "$NOVO/vapid.der"
vapid_privada=$(tail -c +8 "$NOVO/vapid.der" | head -c 32 | base64url)
vapid_publica=$(tail -c 65 "$NOVO/vapid.der" | base64url)
rm "$NOVO/vapid.der"

cat > "$NOVO/segredos/api" <<FIM
DATABASE_URL=postgres://lembra_app:$senha_app@postgres:5432/lembra
MASTER_KEY=$chave_mestra
JWT_SECRET=$jwt
VAPID_PUBLIC_KEY=$vapid_publica
FIM
cat > "$NOVO/segredos/worker" <<FIM
WORKER_DATABASE_URL=postgres://lembra_worker:$senha_worker@postgres:5432/lembra
MASTER_KEY=$chave_mestra
JWT_SECRET=$jwt
VAPID_PUBLIC_KEY=$vapid_publica
VAPID_PRIVATE_KEY=$vapid_privada
VAPID_SUBJECT=mailto:$2
FIM
cat > "$NOVO/segredos/banco" <<FIM
POSTGRES_PASSWORD=$senha_admin
MIGRATION_DATABASE_URL=postgres://postgres:$senha_admin@postgres:5432/lembra
APP_DB_PASSWORD=$senha_app
WORKER_DB_PASSWORD=$senha_worker
FIM
cat > "$NOVO/config" <<FIM
DOMINIO=$1
LEMBRA_REGISTRO=${LEMBRA_REGISTRO-ghcr.io/alexandre-silvaa/}
FIM
sed "s/^DOMINIO /$1 /" "$AQUI/site.caddy" > "$NOVO/site.caddy"
chmod 644 "$NOVO/site.caddy" # não é segredo, e o Caddy da borda precisa ler

mv "$NOVO/segredos" "$NOVO/config" "$NOVO/site.caddy" "$DADOS/"
echo "Segredos criados em $DADOS/segredos."
echo 'Guarde agora uma cópia da pasta no seu gerenciador de senhas. Sem a MASTER_KEY, os lembretes não podem ser lidos, nem com o backup.'
