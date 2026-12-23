import type { Ref } from 'react';

export type ITimeField = {
  readonly label: string;
  /** HH:mm, ou vazio enquanto a pessoa ainda digita. */
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
};

export type IDateTimeField = {
  readonly label: string;
  /** YYYY-MM-DDTHH:mm, ou YYYY-MM-DD no modo `date`. Com a hora incompleta, termina em "T". */
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Fuso do lembrete: define qual dia é "Hoje". */
  readonly timezone: string;
  readonly error?: string;
  readonly mode?: 'datetime' | 'date';
  /** Para o formulário levar o foco ao campo com erro. */
  readonly ref?: Ref<HTMLButtonElement>;
};
