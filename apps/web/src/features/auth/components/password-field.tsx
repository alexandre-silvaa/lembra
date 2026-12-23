import { useState, type ComponentProps } from 'react';
import TextField from '@/shared/components/text-field';

type IPasswordField = Omit<ComponentProps<typeof TextField>, 'type' | 'trailing'> & {
  /** Como o botão chama o campo: "Mostrar senha", "Mostrar confirmação". */
  readonly toggleName?: string;
};

export default function PasswordField({ toggleName = 'senha', ...props }: IPasswordField) {
  const [visible, setVisible] = useState(false);
  const verb = visible ? 'Ocultar' : 'Mostrar';
  return (
    <TextField
      {...props}
      type={visible ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          aria-label={`${verb} ${toggleName}`}
          onClick={() => setVisible((shown) => !shown)}
          className="min-h-11 px-3 text-sm font-medium text-primary"
        >
          {verb}
        </button>
      }
    />
  );
}
