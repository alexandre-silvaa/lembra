# Implantação do lembra

Passo a passo para pôr o lembra no ar numa VM gratuita da Oracle, manter e recuperar. Siga na ordem: cada passo diz o que esperar e o que fazer se der errado.

**Máquina:** Ubuntu 24.04, 1 GB de memória ou mais, `amd64` ou `arm64`.
**Troque nos comandos:** `SEU_IP` pelo IP público e `SEU_DOMINIO` pelo endereço, como `lembra-exemplo.duckdns.org`.

Comandos marcados com **[PC]** rodam no PowerShell do seu computador. Os marcados com **[VM]**, dentro da máquina, depois do SSH.

> **Nunca cole em chat, issue ou print** o conteúdo de `/srv/lembra/segredos`, o token do DuckDNS, a URL do backup ou a chave que começa com `AGE-SECRET-KEY`.

## 1. Preparar a máquina

**[PC]** Entre:

```powershell
ssh -i $HOME\.ssh\id_ed25519_alexandre-labs ubuntu@SEU_IP
```

**[VM]** Baixe o projeto e prepare:

```bash
git clone https://github.com/alexandre-silvaa/lembra.git
sudo bash lembra/deploy/vm/preparar-vm.sh
exit
```

- **Esperado:** `Certo: só entra quem tem a chave.` e `Pronto.` Na instância pequena, leva alguns minutos.
- **Deu errado?** Rode de novo: ele só faz o que falta. Se avisar que o SSH aceita senha, pare e corrija isso antes.

Entre de novo por SSH e confira que `docker ps` responde sem erro.

## 2. Abrir as portas 80 e 443

No painel da Oracle: **Networking → Virtual cloud networks → sua VCN → sub-rede pública → Security List → Add Ingress Rules**.

| Campo | Valor |
|---|---|
| Source CIDR | `0.0.0.0/0` |
| IP Protocol | TCP |
| Destination Port Range | `80,443` |

Não abra mais nenhuma. O banco e a API não têm porta para fora.

## 3. Endereço

Em [duckdns.org](https://www.duckdns.org), crie o nome e aponte para o IP público.

**[PC]** `nslookup SEU_DOMINIO` precisa devolver o IP da VM. Se não devolver, espere alguns minutos.

> As notificações e o app instalado ficam presos ao endereço. Decida o definitivo antes de divulgar.

## 4. Segredos

**[VM]**

```bash
cd ~/lembra
deploy/lembra/scripts/gerar-segredos.sh SEU_DOMINIO SEU_EMAIL
cp /srv/lembra/site.caddy /srv/borda/sites/lembra.caddy
```

O e-mail é o contato que os serviços de notificação usam se houver problema.

**[PC]** Copie os segredos, guarde a pasta no seu gerenciador de senhas e apague a cópia:

```powershell
scp -i $HOME\.ssh\id_ed25519_alexandre-labs -r ubuntu@SEU_IP:/srv/lembra/segredos $HOME\lembra-segredos
# depois de guardar no gerenciador:
Remove-Item -Recurse $HOME\lembra-segredos
```

**Não siga sem guardar.** A `MASTER_KEY` decifra os lembretes: sem ela, nem o backup serve.

## 5. Primeira publicação

Primeiro com o certificado **de teste**, porque o de verdade tem limite de tentativas por semana.

**[VM]**

```bash
cd ~/lembra/deploy/borda
ACME_CA=https://acme-staging-v02.api.letsencrypt.org/directory docker compose up -d
cd ~/lembra
deploy/lembra/scripts/publicar.sh "$(git rev-parse HEAD)"
curl -k https://SEU_DOMINIO/api/health
```

- **Esperado:** `Versão … no ar.` e `{"status":"ok"}`.
- **`Não foi possível baixar`:** o CI desse commit ainda não terminou, ou os pacotes não estão públicos no GitHub (perfil → Packages → pacote → Package settings → Change visibility).
- **O `curl` não responde:** confira o passo 2 e `docker logs borda-caddy-1`.

Funcionou? Troque para o certificado de verdade:

```bash
cd ~/lembra/deploy/borda && docker compose up -d
```

Abra `https://SEU_DOMINIO` no navegador: precisa aparecer o cadeado. Crie sua conta.

**[PC]** Confira que o resto está fechado. As quatro linhas precisam dizer `False`:

```powershell
3000, 5432, 6379, 8080 | ForEach-Object { "$_ $((Test-NetConnection SEU_IP -Port $_ -WarningAction SilentlyContinue).TcpTestSucceeded)" }
```

**Teste de reinício:** crie um lembrete para daqui a 5 minutos e rode `sudo reboot` na VM. Tudo volta sozinho, e o aviso chega **uma vez**.

## 6. Backup

**[PC]** Crie o par de chaves. A privada nunca vai para a VM:

```powershell
winget install FiloSottile.age
age-keygen -o $HOME\lembra-backup.key
```

A linha `Public key: age1…` é a que vai para a VM. Guarde o arquivo `lembra-backup.key` no gerenciador de senhas: sem ele, nenhum backup abre.

**No painel da Oracle** (Storage → Buckets):
1. Crie o bucket `lembra-backup`, privado.
2. Em **Lifecycle Policy Rules**, apague objetos com mais de 30 dias.
3. Em **Pre-Authenticated Requests**, crie uma para o **bucket**, com **Permit object writes** e validade de 1 ano. Copie a URL na hora, porque ela não aparece de novo, e anote o vencimento na agenda.

**[VM]** Abra o arquivo com `nano /srv/lembra/segredos/backup`, escreva as duas linhas e salve. A URL precisa terminar em `/o/`:

```
BACKUP_CHAVE_PUBLICA=age1...
BACKUP_URL=https://.../o/
```

```bash
chmod 600 /srv/lembra/segredos/backup
~/lembra/deploy/lembra/scripts/backup.sh
```

- **Esperado:** `Cópia enviada.`, e o arquivo aparece no bucket.
- **`O envio falhou (resposta 404)`** costuma ser URL incompleta ou vencida.

Agende com `crontab -e`:

```
30 3 * * * $HOME/lembra/deploy/lembra/scripts/backup.sh >> /srv/lembra/backup.log 2>&1
0 9 * * * $HOME/lembra/deploy/lembra/scripts/verificar.sh > /srv/lembra/verificar.log 2>&1
```

**Ensaie a restauração uma vez.** Backup que nunca foi restaurado não é backup. Baixe um arquivo do bucket e siga o passo 9 num Postgres de teste no seu PC (pelo WSL ou Git Bash):

```bash
docker run -d --name ensaio -e POSTGRES_PASSWORD=ensaio -e POSTGRES_DB=lembra postgres:16
bash deploy/lembra/scripts/restaurar.sh ARQUIVO.tar.age CHAVE.key ensaio
docker rm -f -v ensaio
```

O número de contas e lembretes precisa bater com o do app.

## 7. Conferir se está tudo bem

**[VM]** `~/lembra/deploy/lembra/scripts/verificar.sh` responde `Tudo certo.` ou uma linha por problema.

| O que ver | Comando |
|---|---|
| Situação das peças | `docker ps` |
| Registros da API | `docker logs --tail 50 lembra-api-1` |
| Registros do envio de avisos | `docker logs --tail 50 lembra-worker-1` |
| Memória | `free -h` e `docker stats --no-stream` |

## 8. Atualizar e voltar

Espere o CI da `main` ficar verde. **[VM]**

```bash
cd ~/lembra && git pull
deploy/lembra/scripts/publicar.sh "$(git rev-parse HEAD)"
```

Se a versão nova falhar, a anterior volta sozinha. Para voltar por escolha sua:

```bash
deploy/lembra/scripts/publicar.sh --voltar
```

Voltar não desfaz mudanças no banco: elas são sempre compatíveis com a versão anterior.

**Postgres, Redis e Caddy** não mudam ao publicar. Uma vez por mês, depois de um backup:

```bash
cd ~/lembra && docker pull postgres:16 && docker pull redis:7 && docker pull caddy:2-alpine
deploy/lembra/scripts/publicar.sh "$(cat /srv/lembra/versao)"
(cd deploy/borda && docker compose up -d)
```

Nunca troque o `16` do Postgres por outro número sem planejar: os dados não abrem numa versão maior.

## 9. Recuperar numa máquina nova

Serve para quando a Oracle recuperar a VM, para mudar para uma máquina maior ou para qualquer perda total. Você precisa de três coisas: o backup, a chave privada e a pasta de segredos.

1. Faça os passos 1, 2 e 3 na máquina nova.
2. **[VM]** Rode o passo 4 para criar os arquivos.
3. **[PC]** Envie o que você guardou, por cima do que foi criado:

   ```powershell
   scp -i $HOME\.ssh\id_ed25519_alexandre-labs -r PASTA_GUARDADA\* ubuntu@SEU_IP:/srv/lembra/segredos/
   scp -i $HOME\.ssh\id_ed25519_alexandre-labs ARQUIVO.tar.age lembra-backup.key ubuntu@SEU_IP:/home/ubuntu/
   ```

4. **[VM]** Restaure, apague a chave privada e publique:

   ```bash
   cd ~/lembra && chmod 600 /srv/lembra/segredos/*
   LEMBRA_VERSAO=nenhuma docker compose --env-file /srv/lembra/config -f deploy/lembra/compose.yml up -d --wait postgres
   deploy/lembra/scripts/restaurar.sh ~/ARQUIVO.tar.age ~/lembra-backup.key lembra-postgres-1
   shred -u ~/lembra-backup.key
   ```

5. Siga do passo 5 em diante.

> **A Oracle pode recuperar máquinas gratuitas ociosas** depois de 7 dias com pouco uso. Ela avisa por e-mail. Não gere carga falsa: mantenha o backup em dia e este passo ensaiado.

## 10. Trocar de endereço

Todos precisam entrar de novo, reinstalar o app e ativar as notificações no endereço novo.

**[VM]** Edite `DOMINIO=` em `/srv/lembra/config` e a primeira linha depois dos comentários em `/srv/borda/sites/lembra.caddy`. Depois:

```bash
cd ~/lembra && deploy/lembra/scripts/publicar.sh "$(cat /srv/lembra/versao)"
docker restart borda-caddy-1
```

## 11. Outro app na mesma máquina

A borda atende vários. O app novo entra na rede `borda` com um nome próprio e ganha um arquivo em `/srv/borda/sites`:

```
OUTRO_DOMINIO {
	import padrao
	reverse_proxy nome-do-outro-app:8080
}
```

Depois, `docker restart borda-caddy-1`. Na instância de 1 GB, só cabe o lembra.
