import type { IChoiceGroup } from './types';

/** Escolha única entre poucas opções, todas à vista (rádios nativos com aparência de botão). */
export default function ChoiceGroup({ label, options, ...radio }: IChoiceGroup) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-12 cursor-pointer items-center rounded-control border border-control bg-surface px-4 has-checked:border-primary has-checked:bg-primary has-checked:font-semibold has-checked:text-on-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
          >
            <input type="radio" value={option.value} className="sr-only" {...radio} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
