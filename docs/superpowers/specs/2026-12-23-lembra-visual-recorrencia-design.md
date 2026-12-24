# Lembra: visual, usabilidade e repetição por intervalo

Complementa `2026-12-14-lembra-design.md`. Onde os dois divergem, vale este.

## Por quê

O dono testou o app e achou o visual desagradável, os modais ruins no computador, o ícone
de configurações parecido com um sol e o seletor de data nativo ruim. Também precisa de
lembretes que se repetem dentro do dia e por tempo limitado ("a cada 6 horas, por 7 dias").

## Objetivos

1. Direção visual nova, escolhida pelo dono em mockups, para celular e computador.
2. Modal centralizado no computador e folha inferior no celular.
3. Seletor próprio de data e hora.
4. Mostrar ou ocultar a senha; regra de senha no cadastro, no front e na API.
5. Repetição por intervalo, com término e faixa do dia opcionais.
6. Três pendências da revisão anterior: o lembrete adiado que não toca de novo, a aba aberta
   que não atualiza depois da ação na notificação e o "Ativar notificações" que pode girar sem fim.

**Fora do escopo:** deploy (plano 4), escolher dias da semana, vários horários avulsos por dia,
troca de senha e IA.

## Repetição por intervalo

**Aprovado pelo dono**

- Intervalo de 15 minutos a 24 horas, em horas ou minutos.
- Início "Agora": o primeiro aviso vem depois de um intervalo. Início "Em um horário": o
  primeiro aviso é nesse horário.
- Término: nunca (padrão), depois de N dias ou em uma data. Vale também para todo dia, toda
  semana e todo mês. 6 em 6 horas por 7 dias dá 28 avisos.
- Faixa do dia opcional; o padrão é o dia todo.
- O aviso novo substitui o anterior não concluído, que vai para o histórico.
- Adiar ou concluir não desloca os próximos avisos nem o término. Avisos perdidos com o
  servidor fora do ar não são repostos.
- Antes de salvar, o formulário mostra os próximos horários, o total e o último aviso.

**Decisões do plano (o dono pode corrigir)**

| Decisão | Motivo |
|---|---|
| Término de 1 a 365 dias; a data final vai até 366 dias após o primeiro aviso | mantém o resumo rápido de calcular |
| No intervalo, "N dias" são N × 24 h; nas outras repetições, N dias do calendário | mantém os 28 avisos quando há horário de verão |
| Com faixa, a contagem recomeça todo dia no início da faixa; início e fim estão incluídos | "2 em 2 horas entre 8:00 e 22:00" dá sempre 8:00, 10:00, até 22:00 |
| A faixa não atravessa a meia-noite (início antes do fim) | caso raro; dá para incluir depois |
| Primeiro aviso fora da faixa: "Agora" vai para o próximo início de faixa; horário escolhido mostra erro | não muda em silêncio um horário que a pessoa escolheu |
| Editar outro campo não reinicia os N dias; ao editar, o término aparece como data | senão corrigir o título estenderia o tratamento |
| Mudar o intervalo num aviso já enviado recalcula o próximo; num aviso ainda não enviado, vale o horário de "Quando" que está na tela | mudar o horário em silêncio contradiria a prévia; a pessoa pode ajustá-lo ali mesmo |
| Estender uma série encerrada recria o próximo aviso | senão "estender" não teria efeito |
| No intervalo, a notificação nova substitui a anterior no aparelho | evita uma pilha de avisos do mesmo remédio |
| No histórico, o aviso substituído aparece como "Não concluído" | "Cancelado" sugeriria uma ação da pessoa |

## Senha

No cadastro: 10 a 256 caracteres, com maiúscula, minúscula, número e caractere especial (nem
letra, nem número, nem espaço). Letras acentuadas contam. As cinco regras aparecem na tela e são
marcadas enquanto a pessoa digita. O login não valida a força, então as contas atuais continuam
entrando.

## Seletor de data e hora

Botões "Hoje" e "Amanhã", calendário do mês e hora e minuto digitáveis, sem controle nativo.
Dias passados ficam desabilitados. Hoje e amanhã seguem o fuso do lembrete. Navega por setas,
Home, End, Page Up e Page Down.

## Modais

A partir de 640 px: centralizado, no máximo 28 rem de largura. Abaixo disso, folha inferior.
Os dois têm botão "Fechar", fecham com Esc e ao clicar fora, e rolam por dentro se forem altos.

## Direção visual

Escolha do dono em 23/12/2026: **a régua do dia com as cores do fio**, e a pessoa pode trocar para
**manhã, tarde e noite**. O fio com nós sai.

| Token | Claro | Escuro |
|---|---|---|
| background | #F1F3FA | #10142E |
| surface | #FFFFFF | #1A2046 |
| text | #151936 | #ECEEFB |
| text-muted | #565C7A | #A9AFD0 |
| primary | #2A35A8 | #9BA8FF |
| on-primary | #FFFFFF | #10142E |
| border (divisória) | #CDD2E6 | #333B6E |
| control (borda de campo) | #7C83A6 | #7780B8 |
| accent (agora e atrasado; nunca texto) | #F2A900 | #F2A900 |
| on-accent | #151936 | #151936 |
| success | #1F7A4D | #5BD198 |
| error | #B8223F | #FF8A9D |
| morning | #E0E6FB | #2C3570 |
| afternoon | #C2CCF6 | #222A5C |
| night (e madrugada) | #232C7E | #0A0D22 |
| on-night | #FFFFFF | #ECEEFB |

Fontes atuais mantidas (Gabarito e Instrument Sans), sem pacote novo. Raio de 8 px. Escala: 14, 16,
20, 24, 28 e 56 px.

**Comum às duas visões:** seletor "Régua" e "Períodos" abaixo do cabeçalho; círculo à esquerda conclui;
botão "Novo lembrete" no cabeçalho (computador) ou fixo embaixo (celular). "Amanhã" e os dias
seguintes são listas. A escolha fica salva no aparelho, porque celular e computador podem preferir
visões diferentes; o padrão é a régua.

**Régua:** vertical no celular e horizontal a partir de 900 px. Atrasados e avisados ficam num bloco
acima. Vai da hora atual até uma hora depois do último lembrete de hoje, na escala do tempo real, com
uma linha açafrão no agora. Cartões que se sobreporiam são afastados e ligados ao seu horário por um
traço. Sem lembrete hoje, mostra "Nada mais para hoje." no lugar da régua.

**Períodos:** Madrugada (0h às 5h, só se houver lembrete), Manhã (até 12h), Tarde (até 18h) e Noite.
Faixas empilhadas no celular e lado a lado a partir de 900 px. O atrasado de hoje fica no seu período;
os de dias anteriores, num bloco acima. No celular, período vazio que já passou não aparece.

## Abordagens consideradas

- **Onde guardar a repetição:** no campo `recurrence` (jsonb) que já existe, **escolhida**, sem
  migração. Criar todos os avisos de uma vez facilitaria o total, mas complicaria a edição e não
  serve para séries sem fim.
- **Prévia no formulário:** calcular no front com os mesmos casos de teste da API, **escolhida**,
  porque responde na hora. Uma rota de prévia evitaria a cópia da regra, mas faria uma requisição a
  cada mudança de campo.
