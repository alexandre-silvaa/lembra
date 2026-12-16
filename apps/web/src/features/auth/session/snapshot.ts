import { del, get, set } from 'idb-keyval';
import type { IUserApi } from '@/shared/@types/api';

// Mesmo prefixo do cache de lembretes: clearPersistedCache também apaga esta chave.
const KEY = 'lembra-cache:session';

/** O último usuário que entrou neste aparelho, só para abrir offline. Sem token: o servidor decide a sessão. */
export const saveSessionSnapshot = (user: IUserApi): Promise<void> => set(KEY, user);
export const readSessionSnapshot = async (): Promise<IUserApi | null> => (await get<IUserApi>(KEY)) ?? null;
export const clearSessionSnapshot = (): Promise<void> => del(KEY);
