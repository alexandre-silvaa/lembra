import type { ComponentProps } from 'react';

export type ITextField = {
  readonly label: string;
  readonly error?: string;
  readonly hint?: string;
} & ComponentProps<'input'>;
