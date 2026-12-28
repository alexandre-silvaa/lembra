# Pendências

O que as revisões acharam e ficou para depois, de propósito. Nada aqui impede o uso. O número entre parênteses é o plano de origem.

## Segurança

- O worker consegue ler a tabela `users` inteira, e só precisa de algumas colunas (1).
- O dono da função `claim_push_subscription` é o administrador do banco; o ideal é um papel próprio, sem login (1).
- Rotas que não existem não passam pelo limite de requisições (1).
- O token de acesso continua valendo por até 15 minutos depois de sair (1).
- O cookie de renovação poderia usar um caminho restrito e o prefixo `__Host-` (1).
- A senha dos papéis pode aparecer no log do Postgres se `log_statement` for ligado (1).
- A renovação da sessão não tem prazo máximo (1).
- Os botões da notificação recebem o lembrete inteiro na resposta, e o token deles vale 24 h mesmo depois de sair (2).
- O retrato da sessão guardado no aparelho não vence (2).
- As imagens base do Docker são fixadas pela versão, não pelo digest (1).

## Comportamento

- O corpo do aviso diz a hora do envio, e não a do lembrete, o que esconde um atraso (1).
- Duas assinaturas ao mesmo tempo podem passar do limite de 10 aparelhos (1).
- Emoji composto conta como mais de um caractere (1).
- O estado `cancelled` existe no banco e nunca é usado (1).
- `TRUST_PROXY=1` é lido como texto, e não como número de proxies; a implantação usa outro valor (1).
- Erro do servidor ao abrir o app apaga a sessão guardada e a leitura sem conexão (2).
- Sair em uma aba não sai nas outras (2).
- Com fusos diferentes, "Hoje" e "Amanhã" podem aparecer invertidos (2).
- O texto de permissão negada não explica o caso do iPhone (2).
- Ativar notificações pode ficar carregando se o service worker não registrar (2).
- `legacy-peer-deps` vale para o projeto todo; poderia valer só para um pacote (2).
- Podem sair dois toques quando o servidor volta e havia um aviso adiado (3).
- Término antes do próximo aviso é recusado com um texto confuso (3).
- "Até" pode mostrar um dia além do último aviso (3).
- A prévia lista horários passados ao editar um aviso já enviado (3).
- A prévia erra num lembrete mensal do dia 31 editado em mês curto (3).
- Adiantar o horário de um lembrete diário "por N dias" ganha um aviso a mais (3).
- As marcas da régua erram em fusos de meia hora (3).
- No celular, um cartão muito próximo pode cobrir o "Agora" (3).
- Adiar um aviso já substituído responde "já foi concluído" (3).

## Operação

- Ninguém é avisado se a VM inteira cair: falta um monitor externo (4).
- O Caddy da imagem do site registra um erro inofensivo ao iniciar, por não poder gravar no disco (4).
