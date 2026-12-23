import type { IPasswordRule } from '../utils/password-rules';

type IPasswordRules = { readonly rules: readonly IPasswordRule[] };

export default function PasswordRules({ rules }: IPasswordRules) {
  return (
    <ul aria-label="Regras da senha" className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
      {rules.map((rule) => (
        <li key={rule.id} className={`flex items-center gap-1.5 ${rule.met ? 'font-medium text-success' : 'text-text-muted'}`}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            {rule.met ? <path d="M5 12l5 5 9-10" /> : <circle cx="12" cy="12" r="4" />}
          </svg>
          <span>{rule.label}</span>
          <span className="sr-only">{rule.met ? 'cumprida' : 'falta'}</span>
        </li>
      ))}
    </ul>
  );
}
