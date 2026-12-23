import { Link } from 'react-router-dom';
import Button from '@/shared/components/button';
import TextField from '@/shared/components/text-field';
import PasswordField from '../components/password-field';
import type { ILoginPresentation } from './types';

export default function LoginPresentation({ onSubmit, loading, errors, register }: ILoginPresentation) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6 py-10">
      <h1 className="font-display text-3xl font-bold">Entrar</h1>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="E-mail" type="email" autoComplete="email" error={errors.email} {...register('email')} />
        <PasswordField
          label="Senha"
          autoComplete="current-password"
          error={errors.password}
          {...register('password')}
        />
        <Button type="submit" loading={loading}>
          Entrar
        </Button>
      </form>
      <p className="text-text-muted">
        Ainda não tem conta?{' '}
        <Link to="/cadastro" className="font-medium text-primary underline">
          Criar conta
        </Link>
      </p>
    </main>
  );
}
