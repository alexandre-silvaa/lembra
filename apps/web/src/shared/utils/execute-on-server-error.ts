import { AxiosError } from 'axios';

export type IServerError = {
  statusCode: number;
  message: string;
  issues?: { path: string; code: string }[];
};

const GENERIC = 'Algo deu errado do nosso lado. Tente de novo.';
const OFFLINE = 'Não foi possível conectar. Verifique a conexão e tente de novo.';

/** Traduz qualquer falha de request para uma mensagem segura de mostrar (manual, seção 12). */
export function executeOnServerError(error: unknown, task: (res: IServerError, err: AxiosError) => void): void {
  if (!(error instanceof AxiosError)) {
    return task({ statusCode: 500, message: GENERIC }, new AxiosError('Internal error', '500'));
  }
  const response = error.response;
  if (!response) return task({ statusCode: 0, message: OFFLINE }, error);

  const status = response.status;
  const data = (response.data ?? {}) as { message?: unknown; issues?: IServerError['issues'] };

  if (status >= 500) return task({ statusCode: status, message: GENERIC }, error);
  if (status === 429) {
    const seconds = Number(response.headers?.['retry-after']);
    const wait = Number.isFinite(seconds) && seconds > 0 ? ` em ${seconds} segundos` : ' daqui a pouco';
    return task({ statusCode: status, message: `Muitas tentativas. Tente de novo${wait}.` }, error);
  }
  const message = typeof data.message === 'string' && data.message ? data.message : GENERIC;
  return task({ statusCode: status, message, issues: data.issues }, error);
}
