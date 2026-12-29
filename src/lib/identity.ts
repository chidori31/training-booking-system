import type { PrismaClient } from "@prisma/client";
import { compare, hash, truncates } from "bcryptjs";
import { z } from "zod";

export const loginName = z.string()
  .trim()
  .min(4, "Логин должен содержать минимум 4 символа")
  .max(50, "Логин слишком длинный")
  .regex(/^[a-zA-Z0-9._-]+$/, "Используйте латиницу, цифры, точку, дефис или подчёркивание")
  .transform((value) => value.toLowerCase());

const password = z.string()
  .min(8, "Пароль должен содержать минимум 8 символов")
  .max(72, "Пароль слишком длинный");

// Keep the original sign-in limit for existing accounts. New registrations
// must also fit in bcrypt's UTF-8 byte limit.
export const newPassword = password.refine((value) => !truncates(value), {
  message: "Пароль должен занимать не более 72 байт в UTF-8",
});

const credentials = z.object({ login: loginName, password });

export async function authenticate(db: Pick<PrismaClient, "user">, input: unknown) {
  const parsed = credentials.safeParse(input);
  if (!parsed.success) return null;

  const account = await db.user.findUnique({
    where: { login: parsed.data.login },
    select: { id: true, isBlocked: true, passwordHash: true },
  });

  if (!account) {
    // Use the same cost as registration, including for an unknown account.
    await hash(parsed.data.password, 12);
    return null;
  }

  const matches = await compare(parsed.data.password, account.passwordHash);
  return matches && !account.isBlocked ? account.id : null;
}
