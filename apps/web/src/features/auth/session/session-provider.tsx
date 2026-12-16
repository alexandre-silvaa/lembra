import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { IUserApi } from '@/shared/@types/api';
import { useRequestHandler } from '@/shared/hooks';
import { onSessionExpired } from '@/shared/services/session-events';
import { authApi, type ICredentials, type IRegisterBody } from '../api';
import { runLogoutCleanup, runLogoutPrepare } from './logout-tasks';
import { SessionContext } from './session-context';
import type { ISessionStatus } from './types';

type IState = { status: ISessionStatus; user: IUserApi | null };
type ISessionProvider = { readonly children: ReactNode };

const noop = () => undefined;

export default function SessionProvider({ children }: ISessionProvider) {
  const client = useQueryClient();
  const { performRequestWithHandlers } = useRequestHandler();
  const [state, setState] = useState<IState>({ status: 'loading', user: null });

  const endSession = useCallback(async () => {
    client.clear();
    await runLogoutCleanup();
    setState({ status: 'anonymous', user: null });
  }, [client]);

  useEffect(() => {
    let active = true;
    void performRequestWithHandlers({
      showErrorMessage: false,
      setCustomLoader: noop,
      onRequest: async () => {
        const user = await authApi.me();
        if (active) setState({ status: 'authenticated', user });
      },
      onError: async () => {
        if (active) setState({ status: 'anonymous', user: null });
      },
    });
    return () => {
      active = false;
    };
  }, [performRequestWithHandlers]);

  useEffect(() => onSessionExpired(() => void endSession()), [endSession]);

  const login = useCallback(async (body: ICredentials) => {
    setState({ status: 'authenticated', user: await authApi.login(body) });
  }, []);

  const register = useCallback(async (body: IRegisterBody) => {
    setState({ status: 'authenticated', user: await authApi.register(body) });
  }, []);

  const logout = useCallback(async () => {
    const endpoint = await runLogoutPrepare();
    await performRequestWithHandlers({
      showErrorMessage: false,
      setCustomLoader: noop,
      // Sem rede, sair localmente é o que importa: o aparelho não pode ficar logado.
      onRequest: () => authApi.logout(endpoint ? { endpoint } : undefined),
    });
    await endSession();
  }, [performRequestWithHandlers, endSession]);

  const value = useMemo(
    () => ({ status: state.status, user: state.user, login, register, logout }),
    [state, login, register, logout],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}
