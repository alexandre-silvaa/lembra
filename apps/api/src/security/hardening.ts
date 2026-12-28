import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import type { FastifyError, FastifyInstance, FastifyServerOptions } from 'fastify';
import type { ApiConfig } from '../config.js';

export const BODY_LIMIT_BYTES = 100 * 1024;

const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  'password',
  'title',
  'note',
  '*.password',
  '*.title',
  '*.note',
  '*.*.password',
  '*.*.title',
  '*.*.note',
];

/** Opções do pino: nível info e redação de cookie, authorization, senha, título e nota. */
export function loggerOptions(config: ApiConfig, stream?: NodeJS.WritableStream): FastifyServerOptions['logger'] {
  if (!stream && config.nodeEnv === 'test') return false;
  return {
    level: 'info',
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    ...(stream ? { stream } : {}),
  };
}

const CLIENT_ERRORS: Record<number, string> = {
  400: 'Requisição inválida.',
  413: 'Corpo da requisição grande demais.',
  415: 'Tipo de conteúdo não aceito.',
};

/** Cabeçalhos de segurança, CORS restrito ao front e respostas de erro que não vazam detalhes. */
export async function registerHardening(app: FastifyInstance, config: ApiConfig): Promise<void> {
  // A API só fala JSON. O Fastify aceita text/plain por padrão, um tipo "simples" que um
  // formulário de outro site consegue enviar sem pré-requisição CORS.
  app.removeContentTypeParser('text/plain');

  await app.register(helmet);
  await app.register(cors, {
    origin: [new URL(config.webOrigin).origin],
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['content-type', 'x-csrf-token'],
    exposedHeaders: ['retry-after'],
    maxAge: 600,
  });

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ message: 'Rota não encontrada.' }));

  app.setErrorHandler((err: FastifyError, request, reply) => {
    const status = typeof err.statusCode === 'number' && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) {
      // Só o nome e o código: a mensagem pode trazer dados do banco ou de uma URL.
      request.log.error({ errName: err.name, errCode: err.code }, 'erro interno');
      return reply.code(500).send({ message: 'Erro interno. Tente novamente.' });
    }
    const message = err.code === 'FST_ERR_CTP_INVALID_JSON_BODY' ? 'JSON inválido.' : (CLIENT_ERRORS[status] ?? 'Requisição inválida.');
    return reply.code(status).send({ message });
  });
}
