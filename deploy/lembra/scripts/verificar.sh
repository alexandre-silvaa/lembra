#!/usr/bin/env bash
# Confere se o lembra está bem. Sai com 0 e "Tudo certo.", ou com 1 e uma linha por problema.
set -uo pipefail

DADOS=${LEMBRA_DADOS:-/srv/lembra}
AQUI=$(cd "$(dirname "$0")/.." && pwd)
DISCO_MAX=${LEMBRA_DISCO_MAX:-85}
export LEMBRA_VERSAO=${LEMBRA_VERSAO:-$(cat "$DADOS/versao" 2>/dev/null || echo nenhuma)}
url=${LEMBRA_URL:-https://$(sed -n 's/^DOMINIO=//p' "$DADOS/config")}

problemas=0
problema() { echo "$1"; problemas=1; }
compor() { docker compose --env-file "$DADOS/config" -f "$AQUI/compose.yml" "$@" < /dev/null 2> /dev/null; }

rodando=" $(compor ps --services --status running --status paused | tr '\n' ' ')"
for servico in web api worker postgres redis; do
  [[ $rodando == *" $servico "* ]] || problema "O serviço $servico não está rodando."
done

# De fora para dentro: endereço, certificado, proxy de borda, site e API.
curl --fail --silent --output /dev/null --max-time 15 --retry 2 "$url/api/health" || problema "O endereço público não respondeu: $url"

if [[ $rodando == *' postgres '* ]]; then
  atrasados=$(compor exec -T postgres psql -U postgres -d lembra -qAtc \
    "SELECT count(*) FROM reminders WHERE status = 'pending' AND notify_at < now() - interval '2 minutes'")
  if [ -z "$atrasados" ]; then
    problema 'Não consegui consultar o banco.'
  elif [ "$atrasados" -gt 0 ]; then
    problema "Há $atrasados aviso(s) sem sair, vencido(s) há mais de 2 minutos."
  fi
fi

if [ -f "$DADOS/backups/ultimo-envio" ]; then
  read -r quando _ < "$DADOS/backups/ultimo-envio"
  enviado=$(date -d "$quando" +%s 2>/dev/null || echo 0)
  [ $(($(date +%s) - enviado)) -le $((26 * 3600)) ] || problema "O último backup enviado tem mais de 26 horas ($quando)."
else
  problema 'O backup nunca foi enviado para fora da máquina.'
fi

uso=$(df --output=pcent "$DADOS" | tail -1 | tr -dc 0-9)
[ "$uso" -le "$DISCO_MAX" ] || problema "O disco está $uso% cheio."

[ $problemas -eq 0 ] && echo 'Tudo certo.'
exit $problemas
