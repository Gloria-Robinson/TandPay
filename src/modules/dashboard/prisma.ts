import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as typeof globalThis & { tandpayPrisma?: PrismaClient };

export const prisma = globalForPrisma.tandpayPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.tandpayPrisma = prisma;
