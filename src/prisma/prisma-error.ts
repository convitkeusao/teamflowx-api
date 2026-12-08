import { Prisma } from '../generated/prisma/client.js';

export function isPrismaError<Code extends string>(
  error: unknown,
  code: Code,
): error is Prisma.PrismaClientKnownRequestError & { code: Code } {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === code
  );
}
