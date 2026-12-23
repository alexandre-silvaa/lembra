import type { ComponentProps, ReactNode } from 'react';

export type ITextField = {
  readonly label: string;
  readonly error?: string;
  readonly hint?: string;
  /** Botão dentro do campo, à direita. */
  readonly trailing?: ReactNode;
} & ComponentProps<'input'>;
