import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios';
import { describe, expect, it } from 'vitest';
import { executeOnServerError } from './execute-on-server-error';

function apiError(status: number, data: unknown = {}, headers: Record<string, string> = {}) {
  const response = { status, data, headers: new AxiosHeaders(headers), statusText: '', config: { headers: new AxiosHeaders() } } as AxiosResponse;
  return new AxiosError('falhou', String(status), undefined, undefined, response);
}

function run(error: unknown) {
  let received: { statusCode: number; message: string; issues?: { path: string; code: string }[] } | undefined;
  executeOnServerError(error, (res) => {
    received = res;
  });
  return received!;
}

describe('executeOnServerError', () => {
  it('sem resposta (rede) pede para verificar a conexão', () => {
    const err = new AxiosError('Network Error', 'ERR_NETWORK');
    expect(run(err).message).toBe('Não foi possível conectar. Verifique a conexão e tente de novo.');
  });

  it('429 usa o Retry-After', () => {
    expect(run(apiError(429, {}, { 'retry-after': '30' })).message).toBe('Muitas tentativas. Tente de novo em 30 segundos.');
  });

  it('5xx não expõe detalhes do servidor', () => {
    expect(run(apiError(500, { message: 'stack interna' })).message).toBe('Algo deu errado do nosso lado. Tente de novo.');
  });

  it('422 e 401 usam a mensagem e os campos da API', () => {
    const r = run(apiError(422, { message: 'Dados inválidos.', issues: [{ path: 'title', code: 'too_big' }] }));
    expect(r).toMatchObject({ statusCode: 422, message: 'Dados inválidos.', issues: [{ path: 'title', code: 'too_big' }] });
    expect(run(apiError(401, { message: 'E-mail ou senha incorretos.' })).message).toBe('E-mail ou senha incorretos.');
  });

  it('erro que não é do Axios vira mensagem genérica', () => {
    expect(run(new Error('x')).message).toBe('Algo deu errado do nosso lado. Tente de novo.');
  });
});
