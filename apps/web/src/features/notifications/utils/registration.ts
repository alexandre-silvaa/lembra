/** O service worker ativo, ou null se não há. Isolado aqui para os testes injetarem um falso (o jsdom não tem SW). */
export async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.ready;
}
