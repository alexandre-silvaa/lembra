#!/usr/bin/env bash
# Põe uma versão do lembra no ar. Se ela falhar, a anterior continua ou volta sozinha.
#   publicar.sh <versão>    a versão é a tag das imagens (o commit)
#   publicar.sh --voltar    volta para a que estava no ar antes da atual
# Saídas: 0 no ar | 1 falhou, a anterior está no ar | 2 uso errado | 3 falhou, e não há versão no ar
set -euo pipefail

DADOS=${LEMBRA_DADOS:-/srv/lembra}
AQUI=$(cd "$(dirname "$0")/.." && pwd)
PRAZO=${LEMBRA_PRAZO:-180}              # segundos para tudo subir e a API responder
ESTABILIDADE=${LEMBRA_ESTABILIDADE:-15} # segundos que o worker precisa ficar de pé

erro() { echo "$1" >&2; exit 2; }
ler() { cat "$DADOS/$1" 2>/dev/null || true; }
gravar() { echo "$2" > "$DADOS/.$1.novo" && mv "$DADOS/.$1.novo" "$DADOS/$1"; }

[ $# -eq 1 ] || erro 'Uso: publicar.sh <versão> ou publicar.sh --voltar'
[ -f "$DADOS/config" ] || erro "Falta $DADOS/config. Rode antes o gerar-segredos.sh."

exec 9> "$DADOS/.trava"
flock -n 9 || erro 'Já existe uma publicação em andamento.'

atual=$(ler versao)
if [ "$1" = --voltar ]; then
  nova=$(ler versao-anterior)
  [ -n "$nova" ] || erro 'Não há versão anterior para voltar.'
else
  nova=$1
fi
[[ $nova =~ ^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$ ]] || erro 'Versão inválida: use letras, números, ponto, hífen e sublinhado.'

# O 9>&- não deixa a trava com um processo que sobreviva a este script.
compor() {
  local versao=$1
  shift
  LEMBRA_VERSAO=$versao docker compose --env-file "$DADOS/config" -f "$AQUI/compose.yml" "$@" < /dev/null 9>&-
}

retrato_do_worker() {
  local id
  id=$(compor "$1" ps -q worker) && [ -n "$id" ] || return 1
  docker inspect -f '{{.State.Running}} {{.State.StartedAt}}' "$id"
}

subir() {
  local versao=$1 limite=$((SECONDS + PRAZO)) antes
  LEMBRA_VERSAO=$versao timeout -k 5 "$PRAZO" docker compose --env-file "$DADOS/config" -f "$AQUI/compose.yml" \
    up -d --remove-orphans < /dev/null 9>&- || { echo "A versão $versao não ficou pronta em $PRAZO s." >&2; return 1; }
  # Pelo caminho de quem usa, do site até a API; a borda fica para o verificar.sh.
  until compor "$versao" exec -T web wget -q -T 5 -O /dev/null http://127.0.0.1:8080/api/health; do
    [ $SECONDS -lt $limite ] || { echo "A API da versão $versao não respondeu." >&2; return 1; }
    sleep 1
  done
  antes=$(retrato_do_worker "$versao") || return 1
  sleep "$ESTABILIDADE"
  [[ $antes == true* && $antes == "$(retrato_do_worker "$versao")" ]] || { echo "O worker da versão $versao não ficou de pé." >&2; return 1; }
}

# Guarda só a versão no ar e a anterior, para o disco não encher. Imagens feitas na própria máquina ficam.
apagar_antigas() {
  local registro anterior imagem
  registro=${LEMBRA_REGISTRO-$(sed -n 's/^LEMBRA_REGISTRO=//p' "$DADOS/config")}
  anterior=$(ler versao-anterior)
  [ -n "$registro" ] || return 0
  docker image ls --format '{{.Repository}}:{{.Tag}}' | while read -r imagem; do
    case $imagem in
      "${registro}lembra-api:$nova" | "${registro}lembra-web:$nova") ;;
      "${registro}lembra-api:$anterior" | "${registro}lembra-web:$anterior") ;;
      "${registro}lembra-api:"* | "${registro}lembra-web:"*) docker image rm "$imagem" > /dev/null || true ;;
    esac
  done
}

falhar_sem_trocar() {
  echo "$1" >&2
  [ -n "$atual" ] || { echo 'Não há nenhuma versão no ar.' >&2; exit 3; }
  echo "A versão $atual continua no ar." >&2
  exit 1
}

echo "Baixando a versão $nova…"
compor "$nova" pull --quiet --policy missing || falhar_sem_trocar "Não foi possível baixar a versão $nova."

# Voltar precisa ser rápido e não cria nem altera tabelas: dispensa o backup.
if [ -n "$atual" ] && [ "$1" != --voltar ]; then
  if [ -f "$DADOS/segredos/backup" ]; then
    bash "$AQUI/scripts/backup.sh" --local 9>&- || falhar_sem_trocar 'O backup falhou, então nada foi trocado.'
  else
    echo 'Aviso: o backup ainda não foi configurado.' >&2
  fi
fi

echo 'Preparando o banco…'
compor "$nova" run --rm -T preparar || falhar_sem_trocar 'A preparação do banco falhou.'

echo "Trocando para a versão $nova…"
if subir "$nova"; then
  # Publicar de novo a mesma versão não apaga para onde voltar.
  if [ -n "$atual" ] && [ "$atual" != "$nova" ]; then gravar versao-anterior "$atual"; fi
  gravar versao "$nova"
  apagar_antigas || true # a versão já está no ar: uma imagem a mais não é motivo de erro
  echo "Versão $nova no ar."
  exit 0
fi

if [ -n "$atual" ] && [ "$atual" != "$nova" ]; then
  echo "Voltando para a versão $atual…" >&2
  if subir "$atual"; then
    echo "A versão $nova falhou, e a $atual voltou ao ar." >&2
    exit 1
  fi
  echo "ATENÇÃO: a versão $atual também não subiu." >&2
fi
compor "$nova" stop web api worker || true
echo "Não há nenhuma versão no ar. Veja o motivo com: docker logs lembra-api-1" >&2
exit 3
