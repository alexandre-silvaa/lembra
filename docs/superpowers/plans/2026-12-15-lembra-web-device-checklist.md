# Checklist em aparelhos reais (front-end do Lembra)

Requer a API e o worker no ar e **HTTPS** (depende do plano 3). Marque cada item em cada aparelho.

Aparelhos: [ ] iPhone com iOS 16.4 ou mais novo (Safari) · [ ] Android (Chrome)

## Instalar
- [ ] iPhone: no Safari, Configurações mostra o guia de 3 passos e **não** mostra "Ativar notificações".
- [ ] iPhone: Compartilhar > Adicionar à Tela de Início; o ícone (nó no fio, fundo anil) aparece.
- [ ] Android: Configurações mostra "Instalar o lembra"; o app abre sem barra do navegador.

## Notificações
- [ ] Abrir pelo ícone, Configurações > "Ativar notificações" e aceitar a permissão.
- [ ] Criar um lembrete para daqui a 2 minutos e **fechar o app**: o push chega na hora, com título do lembrete, "Agora, às HH:mm" e os botões "Adiar 10 min" e "Concluir".
- [ ] Tocar "Adiar 10 min" com o app fechado: nada abre; o lembrete volta 10 minutos depois e chega de novo.
- [ ] Repetir e tocar "Concluir" com o app fechado: o lembrete aparece em Histórico como Concluído.
- [ ] Tocar no corpo da notificação abre o app.
- [ ] Permissão negada: Configurações mostra como reativar.

## Offline
- [ ] Abrir a lista, ativar o modo avião e reabrir o app: a lista aparece, com a faixa "Sem conexão", e "Novo lembrete" fica desativado.

## Aparelho compartilhado
- [ ] Sair em Configurações: o aparelho **deixa de receber** os lembretes de quem saiu.
- [ ] Entrar com outra conta: nada da conta anterior aparece, nem em modo avião.

## Atualização
- [ ] Publicar uma nova versão: o app mostra "Nova versão disponível. Atualizar" e recarrega ao tocar.
