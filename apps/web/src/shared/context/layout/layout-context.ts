import { createContext } from 'react';

export type INotification = { readonly kind: 'success' | 'error' | 'info'; readonly message: string };
export type IToast = INotification & { readonly id: number };

export type ILayoutContext = {
  readonly loading: boolean;
  readonly toasts: readonly IToast[];
  setLoading(value: boolean): void;
  notify(notification: INotification): void;
  dismiss(id: number): void;
};

export const LayoutContext = createContext<ILayoutContext | null>(null);
