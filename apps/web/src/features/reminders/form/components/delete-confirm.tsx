import Button from '@/shared/components/button';
import Sheet from '@/shared/components/sheet';

type IDeleteConfirm = {
  readonly open: boolean;
  readonly recurring: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
};

export default function DeleteConfirm({ open, recurring, onConfirm, onCancel }: IDeleteConfirm) {
  return (
    <Sheet open={open} title="Excluir lembrete" onClose={onCancel}>
      <p className="mb-4">
        Excluir este lembrete? Não dá para desfazer.{recurring ? ' A repetição também termina.' : ''}
      </p>
      <div className="flex gap-3">
        <Button type="button" variant="danger" onClick={onConfirm}>
          Excluir
        </Button>
        <Button type="button" variant="quiet" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </Sheet>
  );
}
