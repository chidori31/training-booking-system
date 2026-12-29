"use server";

import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { bookingRequest, changeBooking, type Outcome } from "@/lib/booking";
import { prisma } from "@/lib/prisma";

export async function updateBooking(data: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const result = bookingRequest.safeParse({
    workoutId: data.get("workoutId"),
    action: data.get("action"),
    bookingId: data.get("bookingId"),
  });
  const mine = data.get("view") === "mine" ? "view=mine&" : "";

  let notice: Outcome = "changed";
  if (result.success) {
    try {
      notice = await changeBooking(prisma, user.id, result.data);
    } catch {
      notice = "unavailable";
    }
  }
  redirect(`/dashboard?${mine}notice=${notice}#schedule`);
}
