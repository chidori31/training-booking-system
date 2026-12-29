"use server";

import { redirect } from "next/navigation";

import { createUserSession, endCurrentSession } from "@/lib/auth";
import { authenticate } from "@/lib/identity";
import { prisma } from "@/lib/prisma";

export async function loginAction(data: FormData) {
  let userId: string | null;
  try {
    userId = await authenticate(prisma, {
      login: data.get("login"),
      password: data.get("password"),
    });
    if (userId) await createUserSession(userId);
  } catch {
    redirect("/login?error=unavailable");
  }

  if (!userId) redirect("/login?error=credentials");
  redirect("/dashboard");
}

export async function logoutAction() {
  await endCurrentSession();
  redirect("/login");
}
