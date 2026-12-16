import { yupResolver } from '@hookform/resolvers/yup';
import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { useRequestHandler, useSingleFlight } from '@/shared/hooks';
import { useSession } from '../session/use-session';
import LoginPresentation from './presentation';
import { loginSchema, type LoginFormSchema } from './schema';

export default function LoginContainer() {
  const { login } = useSession();
  const navigate = useNavigate();
  const { performRequestWithHandlers } = useRequestHandler();
  const singleFlight = useSingleFlight();
  const [loading, setLoading] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormSchema>({ resolver: yupResolver(loginSchema) });

  const submit = handleSubmit((values) =>
    performRequestWithHandlers({
      setCustomLoader: setLoading,
      onRequest: async () => {
        await login(values);
        void navigate('/', { replace: true });
      },
    }),
  );

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    return singleFlight(() => submit(event));
  };

  return (
    <LoginPresentation
      onSubmit={onSubmit}
      loading={loading}
      errors={{ email: errors.email?.message, password: errors.password?.message }}
      register={register}
    />
  );
}
