import type { FormEventHandler } from 'react';
import type { UseFormRegister } from 'react-hook-form';
import type { LoginFormSchema } from './schema';

export type ILoginPresentation = {
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly loading: boolean;
  readonly errors: { readonly email?: string; readonly password?: string };
  readonly register: UseFormRegister<LoginFormSchema>;
};
