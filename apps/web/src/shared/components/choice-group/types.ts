import type { ComponentProps } from 'react';

export type IChoiceGroup = {
  readonly label: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
} & Omit<ComponentProps<'input'>, 'type' | 'value'>;
