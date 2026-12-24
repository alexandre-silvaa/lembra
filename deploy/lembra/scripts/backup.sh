#!/usr/bin/env bash
# Copia o banco, cifra com a chave pública e envia para fora da máquina. Depois do envio, faz a limpeza.
#   backup.sh           copia, envia e limpa (uso diário)
#   backup.sh --local   só copia (usado antes de publicar)
# A chave privada nunca fica nesta máquina: sem ela, os arquivos não abrem.
set -euo pipefail

DADOS=${LEMBRA_DADOS:-/srv/lembra}
AQUI=$(cd "$(dirname "$0")/.." && pwd)
PASTA=$DADOS/backups
GUARDAR=7

erro() { echo "$1" >&2; exit "${2:-1}"; }
segredo() { sed -n "s/^$1=//p" "$DADOS/segredos/backup"; }

case "${1-}" in
  '') enviar=sim ;;
  --local) enviar= ;;
  *) erro 'Uso: backup.sh [--local]' 2 ;;
esac
[ -f "$DADOS/segredos/backup" ] || erro "Falta $DADOS/segredos/backup. Veja docs/implantacao.md." 2
chave=$(segredo BACKUP_CHAVE_PUBLICA)
[[ $chave =~ ^age1[0-9a-z]{58}$ ]] || erro 'BACKUP_CHAVE_PUBLICA inválida.' 2
if [ "$enviar" ]; then
  url=$(segredo BACKUP_URL)
  # A URL é um segredo: por HTTP, ela passaria aberta pela rede. Só os testes usam HTTP.
  [[ $url =~ ^https://[^[:space:]\"\\]+/$ || ( -n ${LEMBRA_TESTE_HTTP-} && $url =~ ^http://[^[:space:]\"\\]+/$ ) ]] \
    || erro 'BACKUP_URL inválida: precisa começar com https:// e terminar com /.' 2
fi

umask 077
mkdir -p "$PASTA"
exec 8> "$DADOS/.trava-backup"
flock -w 900 8 || erro 'Outro backup está em andamento há mais de 15 minutos.'

versao=$(cat "$DADOS/versao" 2>/dev/null || echo nenhuma)
no_banco() {
  LEMBRA_VERSAO=$versao docker compose --env-file "$DADOS/config" -f "$AQUI/compose.yml" exec -T postgres "$@"
}

parcial=$(mktemp -d "$PASTA/.parcial.XXXXXX")
trap 'rm -rf "$parcial"' EXIT

# Os papéis vão junto, sem senha, porque as permissões das tabelas dependem deles.
no_banco pg_dumpall -U postgres --roles-only --no-role-passwords < /dev/null > "$parcial/papeis.sql" || erro 'Falha ao copiar os papéis do banco.'
no_banco pg_dump -U postgres -Fc lembra < /dev/null > "$parcial/banco.dump" || erro 'Falha ao copiar o banco.'
no_banco pg_restore --list < "$parcial/banco.dump" | grep 'TABLE DATA public users' > /dev/null || erro 'A cópia do banco saiu incompleta.'

nome=lembra-$(date -u +%Y%m%dT%H%M%SZ).tar.age
tar -C "$parcial" -cf - papeis.sql banco.dump | age -r "$chave" -o "$parcial/pronto" || erro 'Falha ao cifrar a cópia.'
mv "$parcial/pronto" "$PASTA/$nome"
rm -rf "$parcial"
echo "Cópia guardada: $PASTA/$nome"

find "$PASTA" -maxdepth 1 -type f -name 'lembra-*.tar.age' -printf '%f\n' | sort -r | tail -n +$((GUARDAR + 1)) \
  | while read -r antigo; do rm -- "$PASTA/$antigo"; done

[ "$enviar" ] || exit 0

# A URL entra pela entrada padrão, para não aparecer na lista de processos, e nenhum erro do curl vai para a tela.
resposta=$(printf 'url = "%s%s"\n' "$url" "$nome" \
  | curl --config - --globoff --silent --retry 3 --connect-timeout 15 --max-time 900 \
      --upload-file "$PASTA/$nome" --output /dev/null --write-out '%{http_code}') || true
[[ $resposta == 2?? ]] || erro "O envio falhou (resposta ${resposta:-nenhuma}). A cópia ficou só nesta máquina. Confira se a URL venceu."
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $nome" > "$PASTA/.envio" && mv "$PASTA/.envio" "$PASTA/ultimo-envio"
echo 'Cópia enviada.'

no_banco psql -U postgres -d lembra -q -v ON_ERROR_STOP=1 < "$AQUI/sql/limpeza.sql" || erro 'O backup deu certo, mas a limpeza falhou.'
