import { Link } from 'react-router-dom';
import Button from '@/shared/components/button';
import TextField from '@/shared/components/text-field';
import AuthLayout from '../components/auth-layout';
import PasswordField from '../components/password-field';
import type { ILoginPresentation } from './types';

export default function LoginPresentation({ onSubmit, loading, errors, register }: ILoginPresentation) {
  return (
    <AuthLayout title="Entrar">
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
    </AuthLayout>
  );
}
