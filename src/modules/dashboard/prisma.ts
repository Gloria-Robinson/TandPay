import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as typeof globalThis & { payloPrisma?: PrismaClient };

export const prisma = globalForPrisma.payloPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.payloPrisma = prisma;
