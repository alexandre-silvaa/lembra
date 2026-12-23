import * as yup from 'yup';
import { charCount } from '@/shared/utils/char-count';
import { isPastBeyondTolerance, localInputToIso } from '../utils/time';

export const TITLE_MAX = 200;
export const NOTE_MAX = 2000;
export const PAST_MESSAGE = 'Escolha um horário que ainda não passou.'; // esta e as três seguintes são as da API
export const WINDOW_MESSAGE = 'O primeiro aviso precisa estar dentro da faixa de horário.';
export const END_MESSAGE = 'O término precisa ser depois do primeiro aviso.';
export const END_TOO_FAR_MESSAGE = 'O término pode ser até um ano depois do primeiro aviso.';
const INTERVAL_MESSAGE = 'Escolha de 15 minutos a 24 horas, em número inteiro.';
const DAYS_MESSAGE = 'Escolha de 1 a 365 dias.';

const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

const isValidZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** Número inteiro digitado, ou NaN: "1.5", "1e2" e vazio não valem. */
const integer = (text: string | undefined) => (/^\d{1,4}$/.test(text ?? '') ? Number(text) : NaN);

export const everyMinutesOf = ({ every, everyUnit }: { every?: string; everyUnit?: string }) =>
  integer(every) * (everyUnit === 'hours' ? 60 : 1);

type IParent = Partial<Record<'recurrence' | 'startMode' | 'endMode' | 'windowMode' | 'windowStart' | 'everyUnit' | 'timezone', string>>;

// Campo escondido não é conferido: só vale o que a pessoa está vendo.
const isInterval = (form: IParent) => form.recurrence === 'interval';
const startsNow = (form: IParent) => isInterval(form) && form.startMode === 'now';
const endsBy = (form: IParent, mode: string) => form.recurrence !== 'none' && form.endMode === mode;
const hasWindow = (form: IParent) => isInterval(form) && form.windowMode === 'range';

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
    .default('')
    .test('filled', 'Escolha o dia e a hora.', function (value) {
      return startsNow(this.parent) || LOCAL_DATE_TIME.test(value);
    })
    .test('not-past', PAST_MESSAGE, function (value) {
      const zone = this.parent.timezone as string;
      // Incompleto e fuso inválido já têm a própria mensagem.
      if (startsNow(this.parent) || !LOCAL_DATE_TIME.test(value) || !isValidZone(zone)) return true;
      // Editar um lembrete atrasado sem mexer no horário não pode ser bloqueado por ele estar no passado.
      if (value === (this.options.context as { unchangedWhen?: string } | undefined)?.unchangedWhen) return true;
      return !isPastBeyondTolerance(localInputToIso(value, zone), new Date());
    }),
  timezone: yup.string().required('Escolha o fuso.').test('iana', 'Escolha um fuso válido.', (value) => isValidZone(value ?? '')),
  recurrence: yup
    .mixed<'none' | 'daily' | 'weekly' | 'monthly' | 'interval'>()
    .oneOf(['none', 'daily', 'weekly', 'monthly', 'interval'], 'Escolha como repete.')
    .required(),
  every: yup
    .string()
    .default('6')
    .test('interval', INTERVAL_MESSAGE, function (every) {
      const minutes = everyMinutesOf({ every, everyUnit: this.parent.everyUnit as string });
      return !isInterval(this.parent) || (minutes >= 15 && minutes <= 1440);
    }),
  everyUnit: yup.mixed<'hours' | 'minutes'>().oneOf(['hours', 'minutes']).default('hours'),
  startMode: yup.mixed<'now' | 'at'>().oneOf(['now', 'at']).default('at'),
  endMode: yup.mixed<'never' | 'days' | 'date'>().oneOf(['never', 'days', 'date']).default('never'),
  endDays: yup
    .string()
    .default('7')
    .test('days', DAYS_MESSAGE, function (value) {
      const days = integer(value);
      return !endsBy(this.parent, 'days') || (days >= 1 && days <= 365);
    }),
  endDate: yup
    .string()
    .default('')
    .test('date', 'Escolha a data do término.', function (value) {
      return !endsBy(this.parent, 'date') || value !== '';
    }),
  windowMode: yup.mixed<'all' | 'range'>().oneOf(['all', 'range']).default('all'),
  windowStart: yup
    .string()
    .default('08:00')
    .test('time', 'Informe a hora de início.', function (value) {
      return !hasWindow(this.parent) || TIME.test(value);
    }),
  windowEnd: yup
    .string()
    .default('22:00')
    .test('time', 'Informe a hora do fim.', function (value) {
      return !hasWindow(this.parent) || TIME.test(value);
    })
    .test('order', 'O início da faixa precisa ser antes do fim.', function (value) {
      const start = this.parent.windowStart as string;
      return !hasWindow(this.parent) || !TIME.test(value) || !TIME.test(start) || start < value;
    }),
});

export type ReminderFormSchema = yup.InferType<typeof reminderFormSchema>;
