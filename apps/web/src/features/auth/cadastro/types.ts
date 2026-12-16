import type { FormEventHandler } from 'react';
import type { UseFormRegister } from 'react-hook-form';
import type { CadastroFormSchema } from './schema';

export type ICadastroPresentation = {
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly loading: boolean;
  readonly errors: { readonly email?: string; readonly password?: string; readonly confirmPassword?: string };
  readonly register: UseFormRegister<CadastroFormSchema>;
};
