import { DateTime } from 'luxon';
import { useNavigate } from 'react-router-dom';
import type { IReminderStatus } from '@/shared/@types/api';
import { useHistory } from '../hooks/use-history';
import HistoryPresentation from './presentation';
import type { IHistoryRow } from './types';

const LABELS: Partial<Record<IReminderStatus, IHistoryRow['statusLabel']>> = {
  done: 'Concluído',
  failed: 'Não enviado',
  sent: 'Avisado',
  cancelled: 'Não concluído',
};

export default function HistoryContainer() {
  const navigate = useNavigate();
  const history = useHistory();

  const rows: IHistoryRow[] = history.items.map((item) => ({
    id: item.id,
    title: item.title,
    when: DateTime.fromISO(item.dueAt, { zone: item.timezone }).setLocale('pt-BR').toFormat("dd LLL, HH:mm"),
    statusLabel: LABELS[item.status] ?? 'Concluído',
  }));

  return (
    <HistoryPresentation
      rows={rows}
      loading={history.loading}
      error={history.error && rows.length === 0}
      hasMore={Boolean(history.hasMore)}
      onLoadMore={() => void history.loadNextPage()}
      onRetry={() => void history.loadFirstPage()}
      onBack={() => void navigate('/')}
    />
  );
}
