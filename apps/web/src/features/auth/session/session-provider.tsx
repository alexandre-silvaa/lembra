import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { IUserApi } from '@/shared/@types/api';
import { useRequestHandler } from '@/shared/hooks';
import { onSessionExpired } from '@/shared/services/session-events';
import { authApi, type ICredentials, type IRegisterBody } from '../api';
import { AxiosError } from 'axios';
import { runLogoutCleanup, runLogoutPrepare } from './logout-tasks';
import { SessionContext } from './session-context';
import { clearSessionSnapshot, readSessionSnapshot, saveSessionSnapshot } from './snapshot';
import type { ISessionStatus } from './types';

type IState = { status: ISessionStatus; user: IUserApi | null };
type ISessionProvider = { readonly children: ReactNode };

const noop = () => undefined;

// Os cookies de sessão são httpOnly: só o servidor os apaga. Se o logout não chegou lá (sem rede, 5xx),
// o aparelho continuaria logado no servidor; este marcador faz o próximo boot refazer o logout antes de tudo.
const LOGOUT_PENDING_KEY = 'lembra:logout-pending';

/** Resposta 4xx de sessão já morta (401, 403, 404) conta como logout feito; rede, 5xx e 429 não. */
const logoutReached = (error: unknown): boolean =>
  error instanceof AxiosError && error.response !== undefined && [401, 403, 404].includes(error.response.status);

export default function SessionProvider({ children }: ISessionProvider) {
  const client = useQueryClient();
  const { performRequestWithHandlers } = useRequestHandler();
  const [state, setState] = useState<IState>({ status: 'loading', user: null });

  const endSession = useCallback(async () => {
    // Sessão expirada não passa pelo logout: desfaz aqui o que o aparelho guardou (a assinatura de push).
    await runLogoutPrepare();
    client.clear();
    await runLogoutCleanup();
    await clearSessionSnapshot();
    setState({ status: 'anonymous', user: null });
  }, [client]);

  useEffect(() => {
    let active = true;
    void performRequestWithHandlers({
      showErrorMessage: false,
      setCustomLoader: noop,
      onRequest: async () => {
        if (localStorage.getItem(LOGOUT_PENDING_KEY)) {
          try {
            await authApi.logout();
            localStorage.removeItem(LOGOUT_PENDING_KEY);
          } catch (error) {
            if (logoutReached(error)) localStorage.removeItem(LOGOUT_PENDING_KEY);
          }
          if (active) setState({ status: 'anonymous', user: null }); // nunca confia no /me antes de sair de verdade
          return;
        }
        const user = await authApi.me();
        await saveSessionSnapshot(user);
        if (active) setState({ status: 'authenticated', user });
      },
      onError: async (error) => {
        // Sem rede não dá para saber se a sessão vale: abre com o último usuário para ler os lembretes salvos.
        const offline = error instanceof AxiosError && !error.response;
        const saved = offline ? await readSessionSnapshot() : null;
        if (!offline) await clearSessionSnapshot();
        if (active) setState(saved ? { status: 'authenticated', user: saved } : { status: 'anonymous', user: null });
      },
    });
    return () => {
      active = false;
    };
  }, [performRequestWithHandlers]);

  useEffect(() => onSessionExpired(() => void endSession()), [endSession]);

  const login = useCallback(async (body: ICredentials) => {
    const user = await authApi.login(body);
    await saveSessionSnapshot(user);
    setState({ status: 'authenticated', user });
  }, []);

  const register = useCallback(async (body: IRegisterBody) => {
    const user = await authApi.register(body);
    await saveSessionSnapshot(user);
    setState({ status: 'authenticated', user });
  }, []);

  const logout = useCallback(async () => {
    const endpoint = await runLogoutPrepare();
    await performRequestWithHandlers({
      showErrorMessage: false,
      setCustomLoader: noop,
      // Sem rede, sair localmente é o que importa na tela; o servidor é avisado no próximo boot.
      onRequest: () => authApi.logout(endpoint ? { endpoint } : undefined),
      onError: async (error) => {
        if (!logoutReached(error)) localStorage.setItem(LOGOUT_PENDING_KEY, '1');
      },
    });
    await endSession();
  }, [performRequestWithHandlers, endSession]);

  const value = useMemo(
    () => ({ status: state.status, user: state.user, login, register, logout }),
    [state, login, register, logout],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}
