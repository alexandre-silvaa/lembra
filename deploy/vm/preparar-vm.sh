#!/usr/bin/env bash
# Prepara um Ubuntu 24.04 novo para receber o lembra. Pode rodar de novo: só faz o que falta.
#   sudo bash preparar-vm.sh
# Não mexe no firewall: a imagem da Oracle já fecha tudo, menos o SSH, e o Docker abre só o que publica.
set -euo pipefail

passo() { printf '\n==> %s\n' "$1"; }
erro() { echo "$1" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || erro 'Rode com sudo: sudo bash preparar-vm.sh'
DONO=${SUDO_USER:-}
if [ -z "$DONO" ] || [ "$DONO" = root ]; then erro 'Rode com sudo a partir do seu usuário, e não direto como root.'; fi
# shellcheck source=/dev/null
. /etc/os-release
[ "${ID:-}" = ubuntu ] || erro "Este script é para Ubuntu, e esta máquina é ${PRETTY_NAME:-outra}."

passo 'Reserva de memória em disco (swap)'
# Primeiro de tudo: com 1 GB, até a instalação de pacotes pode ficar sem memória.
if [ -n "$(swapon --show --noheadings)" ]; then
  echo 'Já existe.'
else
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile > /dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' > /etc/sysctl.d/90-lembra.conf # usa o disco só quando a memória aperta
  sysctl --quiet --load /etc/sysctl.d/90-lembra.conf
  echo 'Criada, com 2 GB.'
fi

passo 'Pacotes e atualizações automáticas de segurança'
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq age ca-certificates curl git unattended-upgrades
cat > /etc/apt/apt.conf.d/52-lembra <<'FIM'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
FIM

passo 'Docker, do repositório oficial'
if command -v docker > /dev/null; then
  echo 'Já instalado.'
else
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -yq docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
systemctl enable --now docker
usermod -aG docker "$DONO"

passo 'Horário, pastas e rede'
timedatectl set-timezone America/Sao_Paulo # para o cron; o app usa o fuso de cada lembrete
install -d -m 700 -o "$DONO" -g "$DONO" /srv/lembra
install -d -m 755 -o "$DONO" -g "$DONO" /srv/borda /srv/borda/sites
docker network inspect borda > /dev/null 2>&1 || docker network create borda > /dev/null
echo 'Prontas: /srv/lembra, /srv/borda/sites e a rede borda.'

passo 'Conferência do SSH'
install -d -m 755 /run/sshd # o Ubuntu 24.04 só cria esta pasta quando alguém conecta, e o sshd -T precisa dela
if grep -qx 'passwordauthentication no' <<< "$(sshd -T)"; then
  echo 'Certo: só entra quem tem a chave.'
else
  echo 'ATENÇÃO: o SSH aceita senha. Pare aqui e corrija antes de continuar.' >&2
  exit 1
fi

printf '\nPronto. Saia (exit) e entre de novo, para o usuário %s poder usar o Docker.\n' "$DONO"
