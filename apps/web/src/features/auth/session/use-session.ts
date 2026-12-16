import { use } from 'react';
import { SessionContext } from './session-context';
import type { ISession } from './types';

export function useSession(): ISession {
  const session = use(SessionContext);
  if (!session) throw new Error('useSession precisa estar dentro de SessionProvider.');
  return session;
}
