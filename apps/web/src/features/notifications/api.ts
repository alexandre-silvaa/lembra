import { http } from '@/shared/services/http';

export const notificationsApi = {
  async vapidPublicKey(): Promise<string> {
    return (await http.get<{ publicKey: string }>('/push/vapid-public-key')).data.publicKey;
  },
  async subscribe(subscription: PushSubscriptionJSON): Promise<void> {
    await http.post('/push/subscriptions', { endpoint: subscription.endpoint, keys: subscription.keys });
  },
  async unsubscribe(endpoint: string): Promise<void> {
    await http.delete('/push/subscriptions', { data: { endpoint } });
  },
};
