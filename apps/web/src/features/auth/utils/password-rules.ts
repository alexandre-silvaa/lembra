import { charCount } from '@/shared/utils/char-count';

export const MIN_PASSWORD = 10;

export type IPasswordRule = {
  readonly id: 'length' | 'upper' | 'lower' | 'digit' | 'special';
  readonly label: string;
  readonly met: boolean;
};

/** As mesmas regras da API (apps/api/src/auth/users.ts): letras acentuadas contam; espaço não é especial. */
export const checkPassword = (value: string): IPasswordRule[] => [
  { id: 'length', label: '10 caracteres', met: charCount(value) >= MIN_PASSWORD },
  { id: 'upper', label: 'Letra maiúscula', met: /\p{Lu}/u.test(value) },
  { id: 'lower', label: 'Letra minúscula', met: /\p{Ll}/u.test(value) },
  { id: 'digit', label: 'Número', met: /\p{Nd}/u.test(value) },
  { id: 'special', label: 'Caractere especial', met: /[^\p{L}\p{N}\s]/u.test(value) },
];
