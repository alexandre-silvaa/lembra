import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import Cookies from 'js-cookie';
import config from '@/shared/config';
import { emitSessionExpired } from './session-events';

const REFRESHED_AT_KEY = 'lembra:refreshed-at';
const RECENT_REFRESH_MS = 10_000;
const AUTH_PATHS_WITHOUT_REFRESH = ['/auth/login', '/auth/register', '/auth/refresh'];
const SAFE_METHODS = ['get', 'head', 'options'];

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean };

export const http = axios.create({ baseURL: config.API.BASE_URL, withCredentials: true });

http.interceptors.request.use((request) => {
  if (!SAFE_METHODS.includes((request.method ?? 'get').toLowerCase())) {
    const csrf = Cookies.get('csrf');
    if (csrf) request.headers.set('x-csrf-token', csrf);
  }
  return request;
});

async function runRefresh(): Promise<void> {
  // Outra aba pode ter renovado enquanto esperávamos a trava: os cookies já são novos.
  const last = Number(localStorage.getItem(REFRESHED_AT_KEY) ?? 0);
  if (Date.now() - last < RECENT_REFRESH_MS) return;
  try {
    await http.post('/auth/refresh');
  } catch (error) {
    if (error instanceof AxiosError && error.response?.status === 401) emitSessionExpired();
    throw error;
  }
  localStorage.setItem(REFRESHED_AT_KEY, String(Date.now()));
}

let refreshInFlight: Promise<void> | null = null;

/** Todas as requisições que levaram 401 esperam o mesmo refresh (e, entre abas, a mesma trava). */
function refreshOnce(): Promise<void> {
  if (!refreshInFlight) {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const run = locks ? locks.request('lembra-refresh', runRefresh) : runRefresh();
    refreshInFlight = Promise.resolve(run).finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

http.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!(error instanceof AxiosError) || error.response?.status !== 401 || !error.config) throw error;
    const original = error.config as RetriableConfig;
    const url = original.url ?? '';
    if (original._retried || AUTH_PATHS_WITHOUT_REFRESH.some((path) => url.startsWith(path))) throw error;

    original._retried = true;
    await refreshOnce();
    return http.request(original);
  },
);
