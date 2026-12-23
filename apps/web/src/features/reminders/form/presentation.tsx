import { Controller } from 'react-hook-form';
import Button from '@/shared/components/button';
import DateTimeField from '@/shared/components/date-time-field';
import Select from '@/shared/components/select';
import TextArea from '@/shared/components/text-area';
import TextField from '@/shared/components/text-field';
import DeleteConfirm from './components/delete-confirm';
import EndField from './components/end-field';
import { IntervalFields, WindowFields } from './components/interval-fields';
import RecurrenceField from './components/recurrence-field';
import SchedulePreview from './components/schedule-preview';
import { NOTE_MAX, TITLE_MAX } from './schema';
import type { IFormPresentation } from './types';

export default function FormPresentation(props: IFormPresentation) {
  const { values, errors, submitting, editing, register, control } = props;
  const fields = { values, errors, register, control };
  const interval = values.recurrence === 'interval';

  if (props.loading) return <p aria-busy="true" className="p-6 text-text-muted">Carregando o lembrete…</p>;
  if (props.loadError) {
    return (
      <main className="p-6">
        <p className="mb-3">Não foi possível carregar o lembrete.</p>
        <Button type="button" variant="quiet" onClick={props.onCancel}>
          Voltar
        </Button>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-dvh max-w-xl px-6 pb-16 pt-6">
      <h1 className="mb-6 font-display text-3xl font-bold">{editing ? 'Editar lembrete' : 'Novo lembrete'}</h1>
      <form onSubmit={(event) => { event.preventDefault(); props.onSubmit(); }} noValidate className="flex flex-col gap-4">
        <TextField
          label="Título"
          error={errors.title}
          hint={`${props.titleCount}/${TITLE_MAX}`}
          autoComplete="off"
          {...register('title')}
        />
        <TextArea
          label="Nota"
          error={errors.note}
          counter={{ current: props.noteCount, max: NOTE_MAX }}
          rows={3}
          {...register('note')}
        />
        <RecurrenceField {...register('recurrence')} />
        {interval && <IntervalFields {...fields} editing={editing} />}
        {!values.startsNow && (
          <Controller
            name="when"
            control={control}
            render={({ field }) => (
              <DateTimeField label="Quando" value={field.value} onChange={field.onChange} ref={field.ref} timezone={values.timezone} error={errors.when} />
            )}
          />
        )}
        <div className="flex items-center justify-between gap-3">
          <p>Fuso: {values.timezone}</p>
          <button type="button" onClick={props.onToggleZone} className="min-h-11 text-primary underline">
            Alterar
          </button>
        </div>
        {props.zoneOpen && <Select label="Fuso" options={props.zones} error={errors.timezone} {...register('timezone')} />}
        {interval && <WindowFields {...fields} />}
        {values.recurrence !== 'none' && <EndField {...fields} />}
        {props.preview && <SchedulePreview lines={props.preview} />}
        <div className="flex flex-wrap gap-3 pt-2">
          <Button type="submit" loading={submitting}>
            Salvar
          </Button>
          <Button type="button" variant="quiet" onClick={props.onCancel}>
            Cancelar
          </Button>
          {props.onDelete && (
            <Button type="button" variant="danger" onClick={props.onDelete}>
              Excluir
            </Button>
          )}
        </div>
      </form>
      <DeleteConfirm
        open={props.confirmingDelete}
        recurring={values.recurring}
        onConfirm={props.onConfirmDelete}
        onCancel={props.onCloseDelete}
      />
    </main>
  );
}
