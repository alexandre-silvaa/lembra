import type { IHomePresentation } from '../types';

type INextReminder = Pick<IHomePresentation, 'next'>;

export default function NextReminder({ next }: INextReminder) {
  if (!next) return null;
  return (
    <section aria-labelledby="proximo" className="mb-8">
      <h2 id="proximo" className="text-base text-text-muted">
        Próximo
      </h2>
      <p className="time text-hero font-extrabold leading-none">{next.time}</p>
      <p title={next.title} className="mt-1 truncate text-xl font-medium">
        {next.title}
      </p>
      {next.relative && <p className="text-text-muted">{next.relative}</p>}
    </section>
  );
}
