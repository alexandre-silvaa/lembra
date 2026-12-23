# Checklist em aparelhos reais (front-end do Lembra)

Requer a API e o worker no ar e **HTTPS** (depende do plano 4). Marque cada item em cada aparelho.

Aparelhos: [ ] iPhone com iOS 16.4 ou mais novo (Safari) · [ ] Android (Chrome)

## Instalar
- [ ] iPhone: no Safari, Configurações mostra o guia de 3 passos e **não** mostra "Ativar notificações".
- [ ] iPhone: Compartilhar > Adicionar à Tela de Início; o ícone (ponto na linha, fundo anil) aparece.
- [ ] Android: Configurações mostra "Instalar o lembra"; o app abre sem barra do navegador.

## Notificações
- [ ] Abrir pelo ícone, Configurações > "Ativar notificações" e aceitar a permissão.
- [ ] Criar um lembrete para daqui a 2 minutos e **fechar o app**: o push chega na hora, com título do lembrete, "Agora, às HH:mm" e os botões "Adiar 10 min" e "Concluir".
- [ ] Tocar "Adiar 10 min" com o app fechado: nada abre; o lembrete volta 10 minutos depois e chega de novo.
- [ ] Repetir e tocar "Concluir" com o app fechado: o lembrete aparece em Histórico como Concluído.
- [ ] Tocar no corpo da notificação abre o app.
- [ ] Permissão negada: Configurações mostra como reativar.

## Repetição por intervalo
- [ ] Criar "A cada 15 minutos", começando agora, por 1 dia, e **fechar o app**: o primeiro aviso chega 15 minutos depois.
- [ ] Sem tocar no primeiro, esperar o segundo: ele **substitui** o anterior na central de notificações e **toca de novo**.
- [ ] Abrir o app: só o aviso mais recente está na lista, e o anterior aparece no Histórico como "Não concluído".
- [ ] Tocar "Adiar 10 min" no aviso: ele volta e toca de novo.
- [ ] Com o app aberto, receber um aviso: a lista se atualiza sozinha em poucos segundos.

## Telas
- [ ] Trocar entre Régua e Períodos, fechar e reabrir: a escolha continua.
- [ ] Escolher o dia no calendário e digitar a hora: o teclado numérico aparece e nada fica escondido atrás dele.
- [ ] Adiar e Excluir abrem como folha na base da tela, sem a página rolar por trás.

## Offline
- [ ] Abrir a lista, ativar o modo avião e reabrir o app: a lista aparece, com a faixa "Sem conexão", e "Novo lembrete" fica desativado.

## Aparelho compartilhado
- [ ] Sair em Configurações: o aparelho **deixa de receber** os lembretes de quem saiu.
- [ ] Entrar com outra conta: nada da conta anterior aparece, nem em modo avião.

## Atualização
- [ ] Publicar uma nova versão: o app mostra "Nova versão disponível. Atualizar" e recarrega ao tocar.
