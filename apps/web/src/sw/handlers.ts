import type { IClickDeps, IClickEvent, IPushAction, IPushDeps } from './types';

const ACTIONS = new Set(['snooze', 'complete']);
const VERB = { snooze: 'adiar', complete: 'concluir' } as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Mostra a notificação do payload; payload malformado é descartado sem lançar (o push não pode derrubar o SW). */
export async function handlePush(data: unknown, deps: IPushDeps): Promise<void> {
  if (!isRecord(data)) return;
  const { reminderId, title, body, actionToken, actions } = data;
  if (typeof title !== 'string' || title === '' || typeof reminderId !== 'string' || reminderId === '') return;

  const safeActions = Array.isArray(actions)
    ? actions.filter((a): a is IPushAction => isRecord(a) && typeof a.title === 'string' && ACTIONS.has(String(a.action)))
    : [];

  await deps.show(title, {
    body: typeof body === 'string' ? body : undefined,
    tag: reminderId, // a mesma notificação não aparece duas vezes
    actions: safeActions,
    data: { reminderId, actionToken: typeof actionToken === 'string' ? actionToken : undefined },
  });
}

/** Ação da notificação: fala com a API usando o token assinado, sem cookie, e só avisa quando algo deu errado. */
export async function handleNotificationClick(event: IClickEvent, deps: IClickDeps): Promise<void> {
  const { action } = event;
  const token = event.data?.actionToken;

  if ((action !== 'snooze' && action !== 'complete') || !token) {
    await deps.focusOrOpen('/');
    return;
  }

  const fail = async (message: string) => {
    await deps.show(message, { tag: 'lembra-acao' });
    await deps.focusOrOpen('/');
  };

  let status: number;
  try {
    const response = await deps.fetch(`${deps.apiBase}/actions`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, action }),
    });
    status = response.status;
  } catch {
    return fail(`Não foi possível ${VERB[action]}. Abra o lembra.`);
  }

  if (status === 200 || (status === 409 && action === 'snooze')) return;
  if (status === 401) return fail('Ação expirada. Abra o lembra.');
  return fail(`Não foi possível ${VERB[action]}. Abra o lembra.`);
}
