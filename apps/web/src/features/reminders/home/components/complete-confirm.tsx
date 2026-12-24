import Button from '@/shared/components/button';
import Sheet from '@/shared/components/sheet';
import type { IHomePresentation } from '../types';

type ICompleteConfirm = {
  readonly reminder: IHomePresentation['confirming'];
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
};

export default function CompleteConfirm({ reminder, onConfirm, onCancel }: ICompleteConfirm) {
  return (
    <Sheet open={reminder !== null} title="Concluir lembrete" onClose={onCancel}>
      <p className="mb-4 break-words">{`Concluir "${reminder?.title}"?`}</p>
      {reminder?.continues && <p className="mb-4 text-text-muted">Só este aviso será concluído. A repetição continua.</p>}
      <div className="flex gap-3">
        <Button onClick={onConfirm}>Concluir</Button>
        <Button variant="quiet" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </Sheet>
  );
}
