import type { FastifyReply } from 'fastify';
import type { ZodError } from 'zod';

export type Issue = { path: string[]; code: string };

/** 422 de validação: só o caminho e o código de cada problema, nunca o valor enviado. */
export function validationFailed(reply: FastifyReply, error: ZodError, message = 'Dados inválidos.') {
  const issues: Issue[] = error.issues.map((i) => ({ path: i.path.map(String), code: i.code }));
  return reply.code(422).send({ message, issues });
}

export function invalidField(reply: FastifyReply, field: string, code: string) {
  return reply.code(422).send({ message: 'Dados inválidos.', issues: [{ path: [field], code }] });
}
