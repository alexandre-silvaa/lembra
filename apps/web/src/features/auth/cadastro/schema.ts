import * as yup from 'yup';
import { checkPassword, MIN_PASSWORD } from '../utils/password-rules';

export const MAX_PASSWORD = 256;

export const cadastroSchema = yup.object({
  email: yup.string().trim().email('Informe um e-mail válido.').required('Informe um e-mail válido.'),
  password: yup
    .string()
    .required('A senha precisa de pelo menos 10 caracteres.')
    .min(MIN_PASSWORD, 'A senha precisa de pelo menos 10 caracteres.')
    .max(MAX_PASSWORD, 'A senha pode ter até 256 caracteres.')
    .test('strong', 'A senha precisa cumprir todas as regras abaixo.', (value) => checkPassword(value ?? '').every((rule) => rule.met)),
  confirmPassword: yup
    .string()
    .required('As senhas não conferem.')
    .oneOf([yup.ref('password')], 'As senhas não conferem.'),
});

export type CadastroFormSchema = yup.InferType<typeof cadastroSchema>;
