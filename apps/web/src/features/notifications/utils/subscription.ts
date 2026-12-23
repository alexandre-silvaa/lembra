import { existingRegistration } from './registration';

/** A assinatura de push deste navegador, ou null. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  return (await existingRegistration())?.pushManager.getSubscription() ?? null;
}
