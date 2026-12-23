import type { IDayView } from '../../hooks/use-day-view';

type IViewSwitch = { readonly view: IDayView; readonly onChange: (view: IDayView) => void };

const OPTIONS = [
  { id: 'ruler', label: 'Régua' },
  { id: 'periods', label: 'Períodos' },
] as const;

export default function ViewSwitch({ view, onChange }: IViewSwitch) {
  return (
    <div role="group" aria-label="Ver o dia como" className="flex gap-1">
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={view === option.id}
          onClick={() => onChange(option.id)}
          className={`min-h-11 rounded-control border px-4 ${view === option.id ? 'border-primary bg-primary font-semibold text-on-primary' : 'border-control bg-surface'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
