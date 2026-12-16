import * as yup from 'yup';
import { charCount } from '@/shared/utils/char-count';
import { isPastBeyondTolerance, localInputToIso } from '../utils/time';

export const TITLE_MAX = 200;
export const NOTE_MAX = 2000;
export const PAST_MESSAGE = 'Escolha um horário que ainda não passou.'; // a mesma da API

const isValidZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

export const reminderFormSchema = yup.object({
  title: yup
    .string()
    .trim()
    .required('Informe um título.')
    .test('max', `O título pode ter até ${TITLE_MAX} caracteres.`, (value) => charCount(value ?? '') <= TITLE_MAX),
  note: yup
    .string()
    .trim()
    .transform((value: string) => (value === '' ? undefined : value))
    .test('max', `A nota pode ter até ${NOTE_MAX} caracteres.`, (value) => charCount(value ?? '') <= NOTE_MAX),
  when: yup
    .string()
    .required('Escolha o dia e a hora.')
    .matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Escolha o dia e a hora.')
    .test('not-past', PAST_MESSAGE, function (value) {
      const zone = this.parent.timezone as string;
      if (!value || !isValidZone(zone)) return true; // fuso inválido já tem a própria mensagem
      // Editar um lembrete atrasado sem mexer no horário não pode ser bloqueado por ele estar no passado.
      if (value === (this.options.context as { unchangedWhen?: string } | undefined)?.unchangedWhen) return true;
      return !isPastBeyondTolerance(localInputToIso(value, zone), new Date());
    }),
  timezone: yup.string().required('Escolha o fuso.').test('iana', 'Escolha um fuso válido.', (value) => isValidZone(value ?? '')),
  recurrence: yup
    .mixed<'none' | 'daily' | 'weekly' | 'monthly'>()
    .oneOf(['none', 'daily', 'weekly', 'monthly'], 'Escolha como repete.')
    .required(),
});

export type ReminderFormSchema = yup.InferType<typeof reminderFormSchema>;
