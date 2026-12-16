import { Link } from 'react-router-dom';
import Button from '@/shared/components/button';
import TextField from '@/shared/components/text-field';
import type { ICadastroPresentation } from './types';

export default function CadastroPresentation({ onSubmit, loading, errors, register }: ICadastroPresentation) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6 py-10">
      <h1 className="font-display text-3xl font-bold">Criar conta</h1>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="E-mail" type="email" autoComplete="email" error={errors.email} {...register('email')} />
        <TextField
          label="Senha"
          type="password"
          autoComplete="new-password"
          hint="Pelo menos 10 caracteres."
          error={errors.password}
          {...register('password')}
        />
        <TextField
          label="Confirme a senha"
          type="password"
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
