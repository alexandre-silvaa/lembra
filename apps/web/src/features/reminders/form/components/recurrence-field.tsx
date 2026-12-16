import type { ComponentProps } from 'react';
import Select from '@/shared/components/select';
import { RECURRENCE_OPTIONS } from '../../utils/recurrence';

type IRecurrenceField = Omit<ComponentProps<typeof Select>, 'label' | 'options'>;

export default function RecurrenceField(props: IRecurrenceField) {
  return <Select label="Repetição" options={RECURRENCE_OPTIONS} {...props} />;
}
