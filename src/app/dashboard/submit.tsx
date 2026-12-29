"use client";

import { useFormStatus } from "react-dom";

import type { Change } from "@/lib/booking";

type Props = {
  action: Change["action"];
  children: string;
  detail: string;
  secondary?: boolean;
};

export function Submit({ action, children, detail, secondary }: Props) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name="action"
      value={action}
      aria-label={`${children} · ${detail}`}
      className={`button ${secondary ? "button--secondary" : "button--primary"}`}
      disabled={pending}
    >
      {children}
    </button>
  );
}
