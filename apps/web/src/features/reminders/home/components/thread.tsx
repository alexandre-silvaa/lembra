import ReminderRow from './reminder-row';
import type { IHomePresentation } from '../types';

type IThread = Pick<IHomePresentation, 'groups' | 'untying' | 'onComplete' | 'onOpen' | 'onSnooze'>;

/** O fio: a linha vertical que liga os nós, a 24 px da borda. */
export default function Thread({ groups, untying, onComplete, onOpen, onSnooze }: IThread) {
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => {
        const headingId = `grupo-${group.label}`;
        return (
          <section key={group.label} aria-labelledby={headingId}>
            <h2 id={headingId} className="mb-1 font-display text-xl font-semibold">
              {group.label}
            </h2>
            <ul aria-labelledby={headingId} className="ml-3 border-l-2 border-primary">
              {group.rows.map((row) => (
                <ReminderRow key={row.id} row={row} untying={untying} onComplete={onComplete} onOpen={onOpen} onSnooze={onSnooze} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
