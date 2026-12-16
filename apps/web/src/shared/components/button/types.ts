import type { ComponentProps } from 'react';

export type IButton = {
  readonly variant?: 'primary' | 'quiet' | 'danger';
  readonly loading?: boolean;
} & ComponentProps<'button'>;
