import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { EmailTakenError, type UserStore } from "./user-store.js";

const publicFields = { id: true, name: true, email: true } as const;

export function createPrismaUserStore(prisma: PrismaClient): UserStore {
  return {
    async create(user) {
      try {
        return await prisma.user.create({ data: user, select: publicFields });
      } catch (err) {
        // P2002 = unique constraint failed (users.email). The database is the final check,
        // so two sign-ups racing with the same email still get a clean 409.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          throw new EmailTakenError();
        }
        throw err;
      }
    },

    findByEmail(email) {
      return prisma.user.findUnique({
        where: { email },
        select: { ...publicFields, passwordHash: true },
      });
    },

    findById(id) {
      return prisma.user.findUnique({ where: { id }, select: publicFields });
    },
  };
}
