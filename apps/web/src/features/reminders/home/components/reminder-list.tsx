import type { IReminderView } from '../types';
import ReminderRow, { type IRowActions } from './reminder-row';

type IReminderList = { readonly label: string; readonly rows: readonly IReminderView[]; readonly className?: string } & IRowActions;

export default function ReminderList({ label, rows, className = '', ...actions }: IReminderList) {
  return (
    <ul aria-label={label} className={className}>
      {rows.map((row) => (
        <li key={row.id} className={`min-w-0 py-1.5 ${actions.completing.has(row.id) ? 'concluindo' : ''}`}>
          <ReminderRow row={row} {...actions} />
        </li>
      ))}
    </ul>
  );
}
