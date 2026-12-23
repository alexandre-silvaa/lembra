import { yupResolver } from '@hookform/resolvers/yup';
import { useState, type FormEvent } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { useRequestHandler, useSingleFlight } from '@/shared/hooks';
import { detectTimezone } from '@/shared/utils/detect-timezone';
import { useSession } from '../session/use-session';
import { checkPassword } from '../utils/password-rules';
import CadastroPresentation from './presentation';
import { cadastroSchema, type CadastroFormSchema } from './schema';

export default function CadastroContainer() {
  const { register: createAccount } = useSession();
  const navigate = useNavigate();
  const { performRequestWithHandlers } = useRequestHandler();
  const singleFlight = useSingleFlight();
  const [loading, setLoading] = useState(false);
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<CadastroFormSchema>({ resolver: yupResolver(cadastroSchema) });

  const password = useWatch({ control, name: 'password' });

  const submit = handleSubmit((values) =>
    performRequestWithHandlers({
      setCustomLoader: setLoading,
      onRequest: async () => {
        await createAccount({ email: values.email, password: values.password, timezone: detectTimezone() });
        void navigate('/', { replace: true });
      },
    }),
  );

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    return singleFlight(() => submit(event));
  };

  return (
    <CadastroPresentation
      onSubmit={onSubmit}
      loading={loading}
      errors={{
        email: errors.email?.message,
        password: errors.password?.message,
        confirmPassword: errors.confirmPassword?.message,
      }}
      rules={checkPassword(password ?? '')}
      register={register}
    />
  );
}
