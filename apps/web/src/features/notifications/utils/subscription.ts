import { getRegistration } from './registration';

/** A assinatura de push deste navegador, ou null. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  return (await getRegistration())?.pushManager.getSubscription() ?? null;
}
