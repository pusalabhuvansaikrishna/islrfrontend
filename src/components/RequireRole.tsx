"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";

const PRIVILEGED_ROLES = ["SuperAdmin", "Admin"];

/**
 * Renders the page only for the listed roles and sends everyone else back to
 * /dashboard. Convenience only: the backend enforces access on every request.
 *
 *   <RequireRole>                                   SuperAdmin, Admin (default)
 *   <RequireRole allowed={["SuperAdmin", "Admin", "RecorderAdmin"]}>
 */
export default function RequireRole({
  children,
  allowed = PRIVILEGED_ROLES,
}: {
  children: ReactNode;
  allowed?: string[];
}) {
  const { user } = useAuth();
  const router = useRouter();
  const isAllowed = !!user && allowed.includes(user.role);

  useEffect(() => {
    if (user && !isAllowed) {
      router.replace("/dashboard");
    }
  }, [user, isAllowed, router]);

  if (!isAllowed) {
    return null;
  }

  return <>{children}</>;
}
