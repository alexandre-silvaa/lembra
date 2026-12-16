import Button from '@/shared/components/button';
import type { ISettingsPresentation } from '../types';

type IInstallSection = ISettingsPresentation['install'];

const IOS_STEPS = [
  'Toque em Compartilhar.',
  'Toque em Adicionar à Tela de Início.',
  'Abra o lembra pelo ícone e ative as notificações.',
] as const;

export default function InstallSection({ mode, onInstall }: IInstallSection) {
  if (mode === 'none') return null;
  return (
    <section aria-labelledby="sec-instalar" className="flex flex-col gap-3">
      <h2 id="sec-instalar" className="font-display text-xl font-semibold">
        Instalar
      </h2>
      {mode === 'installed' && <p className="text-text-muted">O lembra está instalado.</p>}
      {mode === 'prompt' && (
        <Button type="button" onClick={onInstall}>
          Instalar o lembra
        </Button>
      )}
      {mode === 'ios' && (
        <ol aria-label="Instalar no iPhone" className="list-decimal space-y-2 pl-6">
          {IOS_STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
    </section>
  );
}
