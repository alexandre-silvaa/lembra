import * as yup from 'yup';

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 256;

export const cadastroSchema = yup.object({
  email: yup.string().trim().email('Informe um e-mail válido.').required('Informe um e-mail válido.'),
  password: yup
    .string()
    .required('A senha precisa de pelo menos 10 caracteres.')
    .min(MIN_PASSWORD, 'A senha precisa de pelo menos 10 caracteres.')
    .max(MAX_PASSWORD, 'A senha pode ter até 256 caracteres.'),
  confirmPassword: yup
    .string()
    .required('As senhas não conferem.')
    .oneOf([yup.ref('password')], 'As senhas não conferem.'),
});

export type CadastroFormSchema = yup.InferType<typeof cadastroSchema>;
