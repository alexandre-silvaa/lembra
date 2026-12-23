import { Controller } from 'react-hook-form';
import ChoiceGroup from '@/shared/components/choice-group';
import DateTimeField from '@/shared/components/date-time-field';
import TextField from '@/shared/components/text-field';
import type { IFormPresentation } from '../types';

type IEndField = Pick<IFormPresentation, 'register' | 'control' | 'errors' | 'values'>;

const ENDS = [
  { value: 'never', label: 'Nunca' },
  { value: 'days', label: 'Depois de alguns dias' },
  { value: 'date', label: 'Em uma data' },
] as const;

export default function EndField({ register, control, errors, values }: IEndField) {
  return (
    <>
      <ChoiceGroup label="Término" options={ENDS} {...register('endMode')} />
      {values.endMode === 'days' && (
        <TextField label="Quantos dias" inputMode="numeric" autoComplete="off" error={errors.endDays} {...register('endDays')} />
      )}
      {values.endMode === 'date' && (
        <Controller
          name="endDate"
          control={control}
          render={({ field }) => (
            <DateTimeField
              label="Data do término"
              mode="date"
              value={field.value}
              onChange={field.onChange}
              ref={field.ref}
              timezone={values.timezone}
              error={errors.endDate}
            />
          )}
        />
      )}
    </>
  );
}
