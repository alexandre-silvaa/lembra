const READY_TIMEOUT_MS = 10_000;

/**
 * O service worker pronto, para assinar o push; null sem suporte. `ready` nunca rejeita nem desiste: se a
 * instalação falhar, sem este limite o botão "Ativar" ficaria carregando para sempre.
 */
export async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('O service worker não ficou pronto.')), READY_TIMEOUT_MS);
  });
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** O registro que já existe, sem esperar nada: para ler a assinatura atual (inclusive ao sair da conta). */
export async function existingRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}
