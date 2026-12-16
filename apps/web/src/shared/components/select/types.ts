import type { ComponentProps } from 'react';

export type ISelect = {
  readonly label: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly error?: string;
} & Omit<ComponentProps<'select'>, 'children'>;
