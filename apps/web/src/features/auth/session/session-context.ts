import { createContext } from 'react';
import type { ISession } from './types';

export const SessionContext = createContext<ISession | null>(null);
