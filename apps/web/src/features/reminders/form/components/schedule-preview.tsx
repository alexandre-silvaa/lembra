type ISchedulePreview = { readonly lines: readonly string[] };

/** Diz o que vai acontecer antes de salvar; o leitor de tela ouve a cada mudança. */
export default function SchedulePreview({ lines }: ISchedulePreview) {
  return (
    <div role="status" aria-live="polite" aria-label="Prévia dos avisos" className="flex flex-col gap-1 rounded-control bg-morning px-4 py-3">
      {lines.map((line, index) => (
        <p key={line} className={index === 0 ? 'font-medium' : 'text-sm'}>
          {line}
        </p>
      ))}
    </div>
  );
}
