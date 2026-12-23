import { useId } from 'react';
import type { ISelect } from './types';

export default function Select({ label, options, error, id, className = '', ...rest }: ISelect) {
  const generated = useId();
  const selectId = id ?? generated;
  const errorId = `${selectId}-erro`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={selectId} className="text-sm font-semibold">
        {label}
      </label>
      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={`min-h-12 rounded-control border border-control bg-surface px-3 text-base ${className}`}
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error && (
        <p id={errorId} className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}
