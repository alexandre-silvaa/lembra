import type { ComponentProps } from 'react';

export type ITextArea = {
  readonly label: string;
  readonly error?: string;
  /** Mostra "37/2000" ligado ao campo. */
  readonly counter?: { readonly current: number; readonly max: number };
} & ComponentProps<'textarea'>;
