import type { IUserApi } from '@/shared/@types/api';
import type { ICredentials, IRegisterBody } from '../api';

export type ISessionStatus = 'loading' | 'authenticated' | 'anonymous';

export type ISession = {
  readonly status: ISessionStatus;
  readonly user: IUserApi | null;
  login(body: ICredentials): Promise<void>;
  register(body: IRegisterBody): Promise<void>;
  logout(): Promise<void>;
};

/** Outras features entram no logout: `prepare` informa o aparelho, `cleanup` apaga dados locais. */
export type ILogoutTask = {
  prepare?: () => Promise<{ endpoint?: string } | void>;
  cleanup?: () => Promise<void>;
};
