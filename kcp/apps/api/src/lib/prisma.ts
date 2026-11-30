import { PrismaClient } from '@prisma/client';
import type { Prisma } from '@prisma/client';

export const prisma = new PrismaClient();

/** Either the global client or an interactive-transaction client. */
export type Db = Prisma.TransactionClient;
export type Json = Prisma.InputJsonValue;
