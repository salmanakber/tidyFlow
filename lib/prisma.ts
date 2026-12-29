import { PrismaClient } from '@prisma/client';
import { stripPropertyAccessSecrets } from './property-access-sanitize';

// PrismaClient is attached to the `global` object in development to prevent
// exhausting your database connection limit.
// Learn more: https://pris.ly/d/help/next-js-best-practices

const globalForPrisma = global as unknown as { prisma: PrismaClient };

function attachAccessSecretStrip(client: PrismaClient) {
  const flagged = client as PrismaClient & { __accessStrip?: boolean };
  if (!flagged.__accessStrip) {
    client.$use(async (params, next) => {
      const result = await next(params);
      if (
        params.action === 'queryRaw' ||
        params.action === 'executeRaw' ||
        params.action === 'queryRawUnsafe' ||
        params.action === 'executeRawUnsafe'
      ) {
        return result;
      }
      return stripPropertyAccessSecrets(result);
    });
    flagged.__accessStrip = true;
  }
  return client;
}

function createPrismaClient() {
  return attachAccessSecretStrip(
    new PrismaClient({
      log: ['error', 'warn'],
    })
  );
}

export const prisma = attachAccessSecretStrip(globalForPrisma.prisma || createPrismaClient());

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export default prisma;
