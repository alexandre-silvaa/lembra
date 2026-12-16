import type { IUserApi } from '@/shared/@types/api';
import { http } from '@/shared/services/http';

export type ICredentials = { email: string; password: string };
export type IRegisterBody = ICredentials & { timezone: string };

export const authApi = {
  async register(body: IRegisterBody): Promise<IUserApi> {
    return (await http.post<IUserApi>('/auth/register', body)).data;
  },
  /** A API devolve só o id no login; o usuário completo vem de /me. */
  async login(body: ICredentials): Promise<IUserApi> {
    await http.post('/auth/login', body);
    return authApi.me();
  },
  async me(): Promise<IUserApi> {
    return (await http.get<IUserApi>('/me')).data;
  },
  async logout(body?: { endpoint?: string }): Promise<void> {
    await http.post('/auth/logout', body);
  },
};
