# Lembra: visual, usabilidade e repetição por intervalo (plano 3 de 4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar ao lembra um visual aprovado pelo dono, modais e seletor de data próprios, regra de senha e repetição por intervalo com término.

**Architecture:** A repetição continua no jsonb `recurrence`, sem migração: `nextOccurrenceAfter` aprende intervalo, faixa e término e devolve `null` quando a série acaba. O front tem uma cópia pura do cálculo para a prévia, travada pelos mesmos casos em JSON. O visual passa por mockups aprovados antes do código.

**Tech Stack:** o atual (Fastify, zod, pg, luxon; React 19, Tailwind v4, React Hook Form, Yup, Vitest, Testing Library, MSW). Nenhuma dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-23-lembra-visual-recorrencia-design.md`, sobre `docs/superpowers/specs/2026-12-14-lembra-design.md`.

## Global Constraints

- Valem as Global Constraints de `docs/superpowers/plans/2026-12-15-lembra-web.md`, menos os valores de paleta, fonte e layout, que passam a ser os aprovados na tarefa 1.
- Branch `plano-lembra-visual`. Commits em Conventional Commits, em português, sem menção ao Claude. Antes de cada commit, `npm run verify` na raiz (exige Docker aberto pelo dono, com Postgres e Redis no ar).
- Nunca ler nem exibir `.env`. Título, nota e tokens nunca entram em log.
- Limites: intervalo de 15 a 1440 minutos; término de 1 a 365 dias ou data até 366 dias após o primeiro aviso; senha de 10 a 256 caracteres.
- Textos em português do Brasil, frase normal, sem caixa alta e sem setas em botões.

## Review Focus

1. **Aviso adiado que cruza com o próximo da série:** nunca ficam dois avisos ativos da mesma série de intervalo, e a série não para. (Tarefa 3)
2. **Servidor parado por horas ou dias:** sai um aviso só, sem rajada, e a série segue nos horários originais. (Tarefas 2 e 3)
3. **Editar uma série em andamento:** corrigir o título não muda horários nem término; reduzir o término para antes do próximo aviso encerra a série. (Tarefa 4)
4. **"Agora" com o formulário aberto há muito tempo:** o horário conta a partir do toque em Salvar, não da abertura da tela. (Tarefa 9)
5. **Fuso do lembrete diferente do aparelho:** calendário, "Hoje", faixa e prévia usam o fuso do lembrete. (Tarefas 8 e 9)

---

### Task 1: Direção visual (parada para o dono escolher)

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-lembra-visual-recorrencia-design.md` (seção "Direção visual")

**Interfaces:**
- Produces: paleta clara e escura, fontes, escala, raios e layout de cada tela, com valores exatos, usados nas tarefas 6 a 10.

- [ ] **Step 1:** Com a skill `frontend-design`, criar três direções distintas em HTML estático, fora do repositório. Cada uma mostra a tela inicial, o formulário com a repetição por intervalo, o modal de adiar e o cadastro, a 390 px e a 1280 px, em claro e escuro, com textos reais do app. Uma delas evolui o fio com nós; as outras duas não o usam.
- [ ] **Step 2:** Conferir cada uma no navegador nos dois tamanhos. Expected: sem rolagem horizontal e contraste AA nos pares de texto.
- [ ] **Step 3:** Mostrar ao dono, com uma recomendação. **Parar e esperar a escolha.**
- [ ] **Step 4:** Registrar na spec os valores escolhidos (tabela de tokens, fontes, escala e um esboço por tela).
- [ ] **Step 5:** Commit: `docs: registra a direção visual escolhida`.

### Task 2: API, cálculo de intervalo, faixa e término

**Files:**
- Modify: `apps/api/src/reminders/recurrence.ts`, `apps/api/src/reminders/recurrence.test.ts`
- Create: `apps/api/src/reminders/recurrence-cases.json`

**Interfaces:**
- Produces:

```ts
type Window = { start: string; end: string }; // "HH:mm", start < end, ambos incluídos
type Recurrence =
  | { freq: 'daily' | 'weekly' | 'monthly'; anchorDay?: number; anchorTime?: string; until?: string }
  | { freq: 'interval'; everyMinutes: number; window?: Window; until?: string };
// until: instante ISO, exclusivo. Ausente: nunca termina.
type EndInput = { type: 'days'; days: number } | { type: 'date'; date: string }; // date: "YYYY-MM-DD"

nextOccurrenceAfter(previousDue: Date, timezone: string, recurrence: Recurrence, after: Date): Date | null
resolveUntil(firstDue: Date, timezone: string, freq: Recurrence['freq'], end: EndInput): string
isInsideWindow(at: Date, timezone: string, window: Window): boolean
```

Regras:
- Sem faixa: aritmética sobre `previousDue`, sem laço (`previousDue + k × intervalo`, menor `k >= 1` que passa de `after`).
- Com faixa: soma o intervalo; se cair fora da faixa ou em outro dia local, vai para o próximo início de faixa. Para alcançar `after` em outro dia, começar no início da faixa do dia local de `after`.
- `resolveUntil`: `days` no intervalo é `firstDue + N × 24 h`; nas demais, N dias locais. `date` é o início do dia local seguinte.
- Resultado maior ou igual a `until` vira `null`.

- [ ] **Step 1: Escrever os casos** em `recurrence-cases.json`, no formato `{ name, previousDue, timezone, recurrence, after, expected }`, e um `it.each` que os percorre:

| Caso (`America/Sao_Paulo`, UTC-3) | previousDue (local) | after (local) | expected (local) |
|---|---|---|---|
| 6 h, passo simples | 23/12 14:00 | 23/12 14:00 | 23/12 20:00 |
| 6 h, atravessa a meia-noite | 23/12 20:00 | 23/12 20:00 | 24/12 02:00 |
| 6 h, servidor parado 2 dias | 23/12 14:00 | 25/12 15:10 | 25/12 20:00 |
| 15 min, série esquecida 1 ano | 23/12/2026 14:00 | 23/12/2027 14:07 | 23/12/2027 14:15 |
| 2 h, faixa 08:00 a 22:00, inclui o fim | 23/12 20:00 | 23/12 20:00 | 23/12 22:00 |
| 2 h, faixa, depois do fim | 23/12 22:00 | 23/12 22:00 | 24/12 08:00 |
| 2 h, faixa, parado até 3 dias depois 11:10 | 23/12 10:00 | 26/12 11:10 | 26/12 12:00 |
| 24 h, faixa | 23/12 10:00 | 23/12 10:00 | 24/12 08:00 |
| 6 h, próximo igual a until | 23/12 14:00 | 23/12 14:00 | `null` com until 23/12 20:00 |
| diária com until | 23/12 08:00 | 23/12 08:00 | `null` com until 24/12 08:00 |

- [ ] **Step 2: Escrever os testes de contagem e término**

```ts
it('6 em 6 horas por 7 dias dá 28 avisos', () => {
  const first = utc('2026-12-23T17:00:00Z');
  const until = resolveUntil(first, 'America/Sao_Paulo', 'interval', { type: 'days', days: 7 });
  const rec = { freq: 'interval', everyMinutes: 360, until } as const;
  const all = [first];
  for (let n = nextOccurrenceAfter(first, 'America/Sao_Paulo', rec, first); n; n = nextOccurrenceAfter(n, 'America/Sao_Paulo', rec, n)) all.push(n);
  expect(all).toHaveLength(28);
  expect(iso(all.at(-1)!)).toBe('2026-12-30T11:00:00.000Z'); // 08:00 local
});
```

Outros testes, com a mesma contagem: "por 7 dias dá 28 avisos também na semana em que o relógio adianta" (`America/New_York`, início 07/03/2026 08:00); "todo dia por 10 dias dá 10 avisos"; "término em data inclui os avisos daquele dia" (`date: '2026-12-24'` resolve para `2026-12-25T03:00:00.000Z`).
- [ ] **Step 3:** `npm test -w apps/api -- src/reminders/recurrence`. Expected: FAIL (`resolveUntil` não existe; `interval` recusado).
- [ ] **Step 4:** Implementar as três funções. `recurrenceSchema` vira união discriminada por `freq`. Nos chamadores, aceitar `null` só para compilar: `completeReminder` chama `continueSeries` apenas quando há próxima.
- [ ] **Step 5:** Rodar de novo. Expected: PASS, inclusive os testes antigos.
- [ ] **Step 6:** `npm run verify` e commit: `feat: calcula repetição por intervalo com faixa e término`.

### Task 3: Worker, substituição do aviso anterior e notificação

**Files:**
- Modify: `apps/api/src/worker/process-due.ts`, `apps/api/src/worker/process-due.test.ts`, `apps/api/src/reminders/series.ts`, `apps/api/src/reminders/repository.ts` (`completeReminder`), `apps/api/src/reminders/routes.test.ts`, `apps/api/src/push/sender.ts`

**Interfaces:**
- Consumes: `nextOccurrenceAfter(...): Date | null` (tarefa 2).
- Produces: `supersedePrevious(client: PoolClient, row: { id: string; series_id: string; due_at: Date }, now: Date): Promise<void>` em `series.ts`: marca `cancelled` as linhas da série com `due_at` anterior e status `sent` ou `pending`. `PushPayload.tag: string`: o `series_id` no intervalo, o `id` nas demais.

- [ ] **Step 1: Testes no worker**, com a série de 6 h:
  - `'enviar o aviso novo cancela o anterior não concluído'`: anterior `cancelled`, atual `sent`, uma `pending` a +6 h.
  - `'anterior adiado para depois do novo também é substituído, e a série continua'`: nenhum `pending` com `due_at` menor que o do atual; existe exatamente uma próxima.
  - `'adiado que dispara antes do próximo não cria segunda pendente nem cancela a próxima'`.
  - `'falha de entrega com nova tentativa não cancela o anterior'`: resultado `retried`, anterior segue `sent`.
  - `'diária não cancela a anterior'`.
  - `'último aviso: envia e não cria próxima'`.
  - `'parado por 2 dias: um envio só e a próxima no horário original'`.
  - `'tag é a série no intervalo e o id nas demais'`.
- [ ] **Step 2: Testes em rotas:** `'concluir antes da hora cria a próxima do intervalo'` e `'concluir o último aviso não cria próxima'`.
- [ ] **Step 3:** `npm test -w apps/api -- src/worker src/reminders/routes`. Expected: FAIL nos testes de intervalo.
- [ ] **Step 4:** Implementar. No envio com sucesso, e só no intervalo, `supersedePrevious` roda **antes** de `continueSeries`, na mesma transação; senão o aviso adiado impede a criação do próximo.
- [ ] **Step 5:** Rodar de novo. Expected: PASS.
- [ ] **Step 6:** `npm run verify` e commit: `feat: substitui o aviso anterior na repetição por intervalo`.

### Task 4: API, criar e editar com intervalo e término

**Files:**
- Modify: `apps/api/src/reminders/schemas.ts`, `apps/api/src/reminders/repository.ts`, `apps/api/src/reminders/routes.ts`, `apps/api/src/reminders/routes.test.ts`, `apps/api/README.md`

**Interfaces:**
- Consumes: `Recurrence`, `EndInput`, `resolveUntil`, `isInsideWindow` (tarefa 2).
- Produces: corpo de `POST` e `PATCH /reminders`:

```ts
type RecurrenceInput =
  | { freq: 'daily' | 'weekly' | 'monthly'; end?: EndInput | null }
  | { freq: 'interval'; everyMinutes: number; window?: Window | null; end?: EndInput | null };
// end ausente: no POST, nunca termina; no PATCH, mantém o término atual. null: nunca termina.
```

Respostas 422: `'O primeiro aviso precisa estar dentro da faixa de horário.'` e `'O término precisa ser depois do primeiro aviso.'`. `ReminderDto.recurrence` devolve o `Recurrence` guardado.

- [ ] **Step 1: Testes do POST:** cria com 360 min e 7 dias e devolve `until`; `{ freq: 'daily' }` continua aceito; 422 para 14 e 1441 minutos, `everyMinutes: 90.5`, 0 e 366 dias, faixa com início igual ou depois do fim, data `2026-02-30`, primeiro aviso fora da faixa, data anterior ao primeiro aviso e data além de 366 dias.
- [ ] **Step 2: Testes do PATCH:**
  - `'mudar só o título mantém intervalo, faixa e until'`.
  - `'mudar o intervalo sem end mantém o until'`.
  - `'mudar só o horário mantém o until'`; horário novo no `until` ou depois dele responde 422.
  - `'mudar o intervalo de um aviso enviado recalcula a pendente'`: enviado às 14:00, 6 h para 4 h, pendente vai a 18:00, inclusive `notify_at`.
  - `'término antes da próxima pendente apaga a pendente'`.
  - `'estender uma série encerrada cria a próxima'`: último aviso `sent`, sem pendente, `end: null`; passa a existir uma pendente futura.
  - `'reagendar um aviso enviado do intervalo não deixa duas pendentes'`.
  - `'usuário B não altera série do usuário A'`: 404 e linhas intactas.
- [ ] **Step 3:** `npm test -w apps/api -- src/reminders/routes`. Expected: FAIL.
- [ ] **Step 4:** Implementar. `anchored` passa a montar o `Recurrence` completo; todas as linhas da série recebem o mesmo `until`.
- [ ] **Step 5:** Rodar de novo (Expected: PASS) e documentar o corpo no README com o exemplo de 6 em 6 horas por 7 dias.
- [ ] **Step 6:** `npm run verify` e commit: `feat: aceita intervalo, faixa e término nos lembretes`.

### Task 5: Regra de senha na API e no cadastro, e mostrar a senha

**Files:**
- Modify: `apps/api/src/auth/users.ts`, `apps/api/src/auth/routes.ts`, os testes da API que usam `'senha-bem-longa-1'` em cadastro (passam a `'Senha-bem-longa-1'`), `apps/web/src/features/auth/cadastro/{schema.ts,container.tsx,presentation.tsx,types.ts,cadastro.test.tsx}`, `apps/web/src/features/auth/login/{presentation.tsx,login.test.tsx}`
- Create: `apps/web/src/features/auth/components/password-field.tsx`, `apps/web/src/features/auth/components/password-rules.tsx`, `apps/web/src/features/auth/utils/password-rules.ts` e testes

**Interfaces:**
- Produces: API `isStrongPassword(password: string): boolean`; mensagem de `WeakPasswordError`: `'A senha precisa ter pelo menos 10 caracteres, com maiúscula, minúscula, número e caractere especial.'`
- Produces: web `checkPassword(value: string): { id: 'length' | 'upper' | 'lower' | 'digit' | 'special'; label: string; met: boolean }[]`; `PasswordField` com as props de `TextField`, menos `type`.
- Padrões: `\p{Lu}`, `\p{Ll}`, `\p{Nd}` e `[^\p{L}\p{N}\s]`, com a flag `u`. Tamanho por ponto de código.

- [ ] **Step 1: Testes da API:** recusa com 422 `'senha-bem-longa-1'`, `'SENHA-BEM-LONGA-1'`, `'Senha-bem-longa'`, `'SenhaBemLonga1'`, `'Senha bem longa 1'` e `'Senha-1'`; aceita `'Árvore-verde-1'`; um usuário inserido direto no banco com senha fraca continua entrando.
- [ ] **Step 2: Testes do front:** as mesmas senhas em `checkPassword`; a lista marca cada regra ao digitar, com texto além da cor ("cumprida" ou "falta" para leitor de tela); o botão alterna entre "Mostrar senha" e "Ocultar senha", muda o `type`, não envia o formulário e mantém o texto digitado; o login não mostra as regras e aceita enviar senha fraca.
- [ ] **Step 3:** Rodar os dois conjuntos. Expected: FAIL.
- [ ] **Step 4:** Implementar; `PasswordField` nos três campos de senha.
- [ ] **Step 5:** Rodar de novo (Expected: PASS), `npm run verify` e commit: `feat: exige senha forte no cadastro e permite ver a senha`.

### Task 6: Base visual, tela inicial e engrenagem

**Files:**
- Modify: `apps/web/src/shared/styles/index.css`, `apps/web/src/shared/components/{button,text-field,text-area,select,toast-region,update-prompt}/index.tsx`, `apps/web/src/features/reminders/home/{presentation.tsx,home.test.tsx}` e seus `components/`, `apps/web/src/features/reminders/history/*`, `apps/web/src/features/settings/{presentation.tsx,components/*}`, `apps/web/src/features/auth/{login,cadastro}/presentation.tsx`, `apps/web/src/test/contrast*`
- Create: `apps/web/src/shared/components/icons/index.tsx`, `apps/web/src/features/reminders/home/components/{day-ruler,day-periods,view-switch}.tsx`, `apps/web/src/features/reminders/utils/{ruler,periods}.ts`, `apps/web/src/features/reminders/hooks/use-day-view.ts` e testes
- Delete: `apps/web/src/features/reminders/home/components/{knot,thread,next-reminder}.tsx` (substituídos)

**Interfaces:**
- Consumes: direção registrada na spec (tarefa 1); `PasswordField` (tarefa 5).
- Produces: tokens novos com os **mesmos nomes** de hoje; `GearIcon`, `RepeatIcon`, `CloseIcon`, `EyeIcon`, `EyeOffIcon`, `ChevronLeftIcon`, `ChevronRightIcon`, todos com `{ className?: string }` e `aria-hidden`.

- Produces: `layoutRuler(items: { id: string; at: number }[], start: number, end: number, size: number, card: number): { id: string; at: number; offset: number; anchor: number }[]`, `periodOf(iso: string, timezone: string): 'dawn' | 'morning' | 'afternoon' | 'night'` e `useDayView(): ['ruler' | 'periods', (view: 'ruler' | 'periods') => void]` (chave `lembra:day-view`; valor desconhecido ou armazenamento bloqueado vale `ruler`).

- [ ] **Step 0: Testes das visões:** posição proporcional ao tempo; dois lembretes no mesmo minuto não se sobrepõem e mantêm a âncora; 4:59, 5:00, 12:00 e 18:00 caem no período certo no fuso do lembrete; trocar a visão muda a tela e continua depois de recarregar; as duas visões mostram os mesmos lembretes e permitem concluir, abrir e adiar.
- [ ] **Step 1: Testes:** contraste AA dos pares de texto com os valores novos, claro e escuro; no histórico, `cancelled` aparece como "Não concluído". Expected: FAIL.
- [ ] **Step 2:** Aplicar tokens e layout em todas as telas; trocar o ícone de configurações pela engrenagem.
- [ ] **Step 3:** `npm test -w apps/web`. Expected: PASS. Papéis, nomes acessíveis e comportamento não mudam; se um teste de comportamento quebrar, corrigir o código, não o teste.
- [ ] **Step 4:** Conferir no navegador a 390, 768 e 1280 px, claro e escuro. Expected: igual ao mockup aprovado, sem rolagem horizontal, com título de 200 caracteres sem quebrar a linha.
- [ ] **Step 5:** `npm run verify` e commit: `feat: aplica a nova direção visual`.

### Task 7: Modais para computador e celular

**Files:**
- Modify: `apps/web/src/shared/components/sheet/{index.tsx,sheet.test.tsx}`, `apps/web/src/features/reminders/form/components/{snooze-sheet,delete-confirm}.tsx`

**Interfaces:**
- Consumes: `CloseIcon` (tarefa 6).
- Produces: `Sheet` com as mesmas props; ponto de corte `sm` (640 px), só com CSS.

- [ ] **Step 1: Testes:** `'tem botão Fechar que chama onClose'`; `'o foco inicial vai para o conteúdo, não para Fechar'`; `'a página atrás não rola enquanto está aberto e volta a rolar ao fechar'` (`document.body.style.overflow`). Expected: FAIL.
- [ ] **Step 2:** Implementar: folha inferior abaixo de `sm`; acima, centralizado com `max-w-md`; altura máxima de `85dvh` com rolagem interna.
- [ ] **Step 3:** `npm test -w apps/web -- src/shared/components/sheet src/app/a11y src/features/reminders`. Expected: PASS.
- [ ] **Step 4:** Conferir no navegador adiar e excluir a 390 e 1280 px. Expected: folha no celular, diálogo centralizado no computador.
- [ ] **Step 5:** `npm run verify` e commit: `feat: centraliza os modais no computador`.

### Task 8: Seletor de data e hora

**Files:**
- Create: `apps/web/src/shared/components/date-time-field/{index.tsx,calendar.tsx,types.ts,utils.ts,date-time-field.test.tsx,utils.test.ts}`
- Modify: `apps/web/src/features/reminders/form/{container.tsx,presentation.tsx,types.ts,form.test.tsx}`

**Interfaces:**
- Consumes: `Sheet` (tarefa 7) e os ícones de seta (tarefa 6).
- Produces: `DateTimeField` com `{ label: string; value: string; onChange: (value: string) => void; timezone: string; error?: string; mode?: 'datetime' | 'date' }`; `value` é `YYYY-MM-DDTHH:mm`, ou `YYYY-MM-DD` em `date`.
- Produces: `TimeField` com `{ label: string; value: string; onChange: (value: string) => void; error?: string }`, `value` em `HH:mm`.
- Produces: `buildMonth(year: number, month: number): (string | null)[][]`, com a semana começando no domingo.

- [ ] **Step 1: Testes de `buildMonth`:** fevereiro de 2028 tem 29 dias; o primeiro dia cai na coluna certa em dezembro de 2026 (terça).
- [ ] **Step 2: Testes do campo**, com relógio em 24/12/2026 02:30 UTC e fuso `America/Sao_Paulo` (lá ainda é dia 23): "Hoje" escolhe 23 e "Amanhã" 24, mantendo a hora; dia 22 desabilitado; setas movem 1 e 7 dias; Page Down vai a janeiro com o dia ajustado; Enter escolhe; Esc fecha sem mudar e devolve o foco; hora 24 e minuto 60 são recusados; digitar `9` e `5` resulta em `09:05`; o dia escolhido tem `aria-selected` e nome completo ("quarta-feira, 23 de dezembro de 2026").
- [ ] **Step 3:** Expected: FAIL. Implementar com o padrão grid do WAI-ARIA e foco móvel (`tabIndex` 0 em um dia só).
- [ ] **Step 4:** Trocar o `datetime-local` do formulário por `Controller` + `DateTimeField`. Os testes do formulário passam a escolher data e hora pelo componente; mensagens e validações não mudam.
- [ ] **Step 5:** `npm test -w apps/web`. Expected: PASS, e `grep -rn "datetime-local" apps/web/src` não encontra nada.
- [ ] **Step 6:** Conferir no navegador, claro e escuro, só com o teclado e com o mouse. `npm run verify` e commit: `feat: adiciona seletor próprio de data e hora`.

### Task 9: Repetição por intervalo no formulário

**Files:**
- Create: `apps/web/src/features/reminders/utils/{occurrences.ts,occurrences.test.ts}`, `apps/web/src/features/reminders/form/components/{interval-fields,end-field,schedule-preview}.tsx`
- Modify: `apps/web/src/shared/@types/api.ts`, `apps/web/src/features/reminders/{types.ts,utils/recurrence.ts}`, `apps/web/src/features/reminders/form/{schema.ts,schema.test.ts,container.tsx,presentation.tsx,types.ts,form.test.tsx}`

**Interfaces:**
- Consumes: `RecurrenceInput` e as mensagens 422 (tarefa 4); `recurrence-cases.json` (tarefa 2); `DateTimeField` e `TimeField` (tarefa 8).
- Produces: `summarize(first: Date, timezone: string, recurrence: IRecurrenceApi): { next: Date[]; total: number | null; last: Date | null }`; `next` tem até 4 itens; `total` e `last` são `null` sem término.
- Produces: `firstDueFromNow(now: Date, timezone: string, everyMinutes: number, window?: { start: string; end: string }): Date`.

Campos novos do formulário: `every` (número), `everyUnit` (`'hours' | 'minutes'`), `startMode` (`'now' | 'at'`), `endMode` (`'never' | 'days' | 'date'`), `endDays`, `endDate`, `windowMode` (`'all' | 'range'`), `windowStart`, `windowEnd`. Padrões: 6 horas, agora, nunca, 7 dias, dia todo, 08:00 e 22:00. Opção nova na lista: "A cada algumas horas".

- [ ] **Step 1: Teste de paridade:** `occurrences.test.ts` lê `apps/api/src/reminders/recurrence-cases.json` com `readFileSync` e exige o mesmo resultado em todos os casos.
- [ ] **Step 2: Testes de resumo:** 23/12/2026 14:00, 6 h, 7 dias: `total` 28, `last` 30/12 08:00 e `next` 14:00, 20:00, 02:00, 08:00. `firstDueFromNow` às 21:30 com 2 h e faixa 08:00 a 22:00 dá 08:00 do dia seguinte.
- [ ] **Step 3: Testes do formulário:**
  - `'a cada 6 horas, agora, por 7 dias'`: o corpo do POST tem `everyMinutes: 360`, `end: { type: 'days', days: 7 }` e `dueAt` 6 h depois do toque em Salvar, mesmo com o formulário aberto há 40 minutos.
  - a prévia mostra "28 avisos. Primeiro hoje às 14:00, último em 30/12 às 08:00."; sem término, mostra só os próximos horários.
  - 10 minutos, 25 horas, campo vazio e faixa invertida mostram erro no campo e não enviam.
  - "Quando" some no início "Agora" e aparece em "Em um horário".
  - "Todo dia" também oferece término e não mostra intervalo nem faixa.
  - editar mostra intervalo, faixa e término como data, sem a opção "Agora"; mudar só o título envia só `title`; mudar só o intervalo não envia `end`.
  - as duas mensagens 422 novas aparecem no campo certo.
- [ ] **Step 4:** Expected: FAIL. Implementar. A prévia usa `aria-live="polite"`.
- [ ] **Step 5:** `npm test -w apps/web`. Expected: PASS.
- [ ] **Step 6:** `npm run verify` e commit: `feat: permite repetir a cada algumas horas com término`.

### Task 10: Notificações que tocam de novo e tela sempre atual

**Files:**
- Modify: `apps/web/src/sw.ts`, `apps/web/src/sw/{handlers.ts,handlers.test.ts,types.ts}`, `apps/web/src/features/notifications/utils/registration.ts`, `apps/web/src/app/providers.tsx`
- Create: `apps/web/src/features/reminders/hooks/{use-remote-changes.ts,use-remote-changes.test.tsx}`, `apps/web/src/features/reminders/remote-changes.tsx`, `apps/web/src/features/notifications/utils/registration.test.ts`

**Interfaces:**
- Consumes: `PushPayload.tag` (tarefa 3).
- Produces: mensagem do service worker para as abas `{ type: 'REMINDERS_CHANGED' }`; `announce(): Promise<void>` em `IPushDeps`; `useRemoteChanges(): void`, montado no app por um componente sem tela exportado em `features/reminders/index.ts`.

- [ ] **Step 1: Testes:** a notificação usa `payload.tag` (sem ele, `reminderId`) com `renotify: true`; push e ação com status 200 chamam `announce`, ação com erro não; a mensagem na aba invalida as consultas de lembretes do usuário, e outra mensagem não; `getRegistration` lança erro depois de 10 s sem service worker, e "Ativar notificações" mostra "Não foi possível ativar. Tente de novo." e volta a ficar disponível; o Sair não espera mais que o limite nem deixa de concluir se esse erro ocorrer.
- [ ] **Step 2:** Expected: FAIL. Implementar.
- [ ] **Step 3:** `npm test -w apps/web` e `npm run build -w apps/web`. Expected: PASS e `dist/sw.js` gerado.
- [ ] **Step 4:** `npm run verify` e commit: `fix: toca de novo ao adiar e atualiza a aba aberta`.

### Task 11: Verificação final

**Files:**
- Modify: `README.md`, `apps/web/README.md`, `docs/superpowers/plans/2026-12-15-lembra-web-device-checklist.md`

- [ ] **Step 1:** Acrescentar ao checklist de aparelho: repetição de 15 minutos com o app fechado, substituição da notificação anterior, novo toque após adiar, seletor e modais no iPhone e no Android.
- [ ] **Step 2:** Rodar `npm run verify`, `npm run build` e `npm run docker:build`. Expected: os três saem com 0.
- [ ] **Step 3:** Com o app rodando, criar "a cada 15 minutos, por 1 dia" no navegador e esperar dois avisos. Expected: o segundo substitui o primeiro, que aparece no histórico como "Não concluído".
- [ ] **Step 4:** Commit: `docs: documenta a repetição por intervalo e o novo visual`.
