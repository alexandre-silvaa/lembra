#!/usr/bin/env bash
# Põe um backup num Postgres vazio. Rode fora da VM ou numa VM nova, nunca na que está no ar.
#   restaurar.sh <arquivo .tar.age> <arquivo com a chave privada> <contêiner do Postgres vazio>
# Só restaure um arquivo que você mesmo baixou do seu backup: o conteúdo é executado no banco.
set -euo pipefail

erro() { echo "$1" >&2; exit "${2:-1}"; }

[ $# -eq 3 ] || erro 'Uso: restaurar.sh <arquivo> <chave privada> <contêiner do Postgres vazio>' 2
arquivo=$1 chave=$2 conteiner=$3
[ -f "$arquivo" ] || erro "Arquivo não encontrado: $arquivo" 2
[ -f "$chave" ] || erro "Chave não encontrada: $chave" 2

no_banco() { docker exec -i "$conteiner" "$@"; }
sql() { no_banco psql -U postgres -d lembra -v ON_ERROR_STOP=1 -qAt "$@"; }

existentes=$(sql -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'" < /dev/null) \
  || erro "Não consegui falar com o banco no contêiner $conteiner." 2
[ "$existentes" = 0 ] || erro 'O banco não está vazio. Nada foi alterado.' 2

umask 077
pasta=$(mktemp -d)
trap 'rm -rf "$pasta"' EXIT
age -d -i "$chave" -o "$pasta/tudo.tar" "$arquivo" || erro 'Não foi possível abrir o arquivo. Confira a chave.'
tar -C "$pasta" -xf "$pasta/tudo.tar" papeis.sql banco.dump || erro 'O arquivo não tem o conteúdo esperado.'

# Só os papéis do lembra: o administrador da máquina nova continua como está. As senhas vêm depois, do publicar.sh.
{
  sed -nE "s/^CREATE ROLE (lembra_[a-z]+);$/SELECT 'CREATE ROLE \1' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '\1') \\\\gexec/p" "$pasta/papeis.sql"
  grep -E '^ALTER ROLE lembra_[a-z]+ WITH ' "$pasta/papeis.sql"
} | sql || erro 'Falha ao criar os papéis do banco.'
no_banco pg_restore -U postgres -d lembra --no-owner --exit-on-error --single-transaction < "$pasta/banco.dump" || erro 'Falha ao restaurar. O banco continua vazio.'

echo "Restaurado: $(sql -c 'SELECT count(*) FROM users' < /dev/null) contas e $(sql -c 'SELECT count(*) FROM reminders' < /dev/null) lembretes."
echo 'Agora confira se a MASTER_KEY é a mesma de antes e rode o publicar.sh.'
