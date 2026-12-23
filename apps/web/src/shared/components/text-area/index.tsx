import { useId } from 'react';
import type { ITextArea } from './types';

export default function TextArea({ label, error, counter, id, className = '', ...rest }: ITextArea) {
  const generated = useId();
  const areaId = id ?? generated;
  const errorId = `${areaId}-erro`;
  const counterId = `${areaId}-contador`;
  const describedBy = [error ? errorId : null, counter ? counterId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={areaId} className="text-sm font-semibold">
        {label}
      </label>
      <textarea
        id={areaId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`min-h-24 rounded-control border border-control bg-surface px-3 py-2 text-base ${className}`}
        {...rest}
      />
      {counter && (
        <p id={counterId} className={`text-sm ${counter.current > counter.max ? 'text-error' : 'text-text-muted'}`}>
          {counter.current}/{counter.max}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}
