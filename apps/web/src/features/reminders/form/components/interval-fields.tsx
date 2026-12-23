import { Controller } from 'react-hook-form';
import ChoiceGroup from '@/shared/components/choice-group';
import { TimeField } from '@/shared/components/date-time-field';
import Select from '@/shared/components/select';
import TextField from '@/shared/components/text-field';
import type { IFormPresentation } from '../types';

type IFields = Pick<IFormPresentation, 'register' | 'control' | 'errors' | 'values'>;

const UNITS = [
  { value: 'hours', label: 'horas' },
  { value: 'minutes', label: 'minutos' },
] as const;
const STARTS = [
  { value: 'now', label: 'Agora' },
  { value: 'at', label: 'Em um horário' },
] as const;
const WINDOWS = [
  { value: 'all', label: 'O dia todo' },
  { value: 'range', label: 'Só em uma faixa' },
] as const;

export function IntervalFields({ register, errors, editing }: IFields & { readonly editing: boolean }) {
  return (
    <>
      <div className="grid grid-cols-2 items-start gap-3">
        <TextField label="A cada" inputMode="numeric" autoComplete="off" error={errors.every} {...register('every')} />
        <Select label="Unidade" options={UNITS} {...register('everyUnit')} />
      </div>
      {!editing && <ChoiceGroup label="Começar" options={STARTS} {...register('startMode')} />}
    </>
  );
}

export function WindowFields({ register, control, errors, values }: IFields) {
  return (
    <>
      <ChoiceGroup label="Horários do dia" options={WINDOWS} {...register('windowMode')} />
      {values.windowMode === 'range' && (
        <div className="flex flex-wrap gap-6">
          <Controller
            name="windowStart"
            control={control}
            render={({ field }) => <TimeField label="Das" value={field.value} onChange={field.onChange} error={errors.windowStart} />}
          />
          <Controller
            name="windowEnd"
            control={control}
            render={({ field }) => <TimeField label="Até" value={field.value} onChange={field.onChange} error={errors.windowEnd} />}
          />
        </div>
      )}
    </>
  );
}
