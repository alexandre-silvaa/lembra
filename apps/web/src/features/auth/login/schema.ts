import * as yup from 'yup';

export const loginSchema = yup.object({
  email: yup.string().trim().email('Informe um e-mail válido.').required('Informe um e-mail válido.'),
  password: yup.string().required('Informe a senha.'),
});

export type LoginFormSchema = yup.InferType<typeof loginSchema>;
