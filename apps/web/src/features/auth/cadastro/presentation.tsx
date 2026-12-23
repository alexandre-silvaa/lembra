import { Link } from 'react-router-dom';
import Button from '@/shared/components/button';
import TextField from '@/shared/components/text-field';
import PasswordField from '../components/password-field';
import PasswordRules from '../components/password-rules';
import type { ICadastroPresentation } from './types';

export default function CadastroPresentation({ onSubmit, loading, errors, rules, register }: ICadastroPresentation) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6 py-10">
      <h1 className="font-display text-3xl font-bold">Criar conta</h1>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="E-mail" type="email" autoComplete="email" error={errors.email} {...register('email')} />
        <PasswordField label="Senha" autoComplete="new-password" error={errors.password} {...register('password')} />
        <PasswordRules rules={rules} />
        <PasswordField
          label="Confirme a senha"
          toggleName="confirmação"
          autoComplete="new-password"
          error={errors.confirmPassword}
          {...register('confirmPassword')}
        />
        <Button type="submit" loading={loading}>
          Criar conta
        </Button>
      </form>
      <p className="text-text-muted">
        Já tem conta?{' '}
        <Link to="/entrar" className="font-medium text-primary underline">
          Entrar
        </Link>
      </p>
    </main>
  );
}
