import type { IPageApi, IReminderApi } from '@/shared/@types/api';
import { http } from '@/shared/services/http';
import type { ICreateReminder, IListParams } from './types';

export const remindersApi = {
  async list(params: IListParams): Promise<IPageApi<IReminderApi>> {
    return (await http.get<IPageApi<IReminderApi>>('/reminders', { params })).data;
  },
  async get(id: string): Promise<IReminderApi> {
    return (await http.get<IReminderApi>(`/reminders/${id}`)).data;
  },
  async create(body: ICreateReminder): Promise<IReminderApi> {
    return (await http.post<IReminderApi>('/reminders', body)).data;
  },
  async update(id: string, body: Partial<ICreateReminder>): Promise<IReminderApi> {
    return (await http.patch<IReminderApi>(`/reminders/${id}`, body)).data;
  },
  async remove(id: string): Promise<void> {
    await http.delete(`/reminders/${id}`);
  },
  async complete(id: string): Promise<IReminderApi> {
    return (await http.post<IReminderApi>(`/reminders/${id}/complete`)).data;
  },
  async snooze(id: string, minutes: number): Promise<IReminderApi> {
    return (await http.post<IReminderApi>(`/reminders/${id}/snooze`, { minutes })).data;
  },
};
