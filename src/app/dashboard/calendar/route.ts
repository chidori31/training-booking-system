import { getCurrentUser } from "@/lib/auth";
import { calendarResponse } from "@/lib/calendar";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  const id = new URL(request.url).searchParams.get("workout");
  return calendarResponse(prisma, user?.id ?? null, id, new Date());
}
