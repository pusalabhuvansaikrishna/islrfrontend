"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { canAccess } from "@/lib/access";

/**
 * Renders a dashboard page only for users who may open it, by the same table
 * the sidebar uses (lib/access.ts NAV_GROUPS, keyed by the page's href), and
 * sends everyone else back to /dashboard. Convenience only: the backend
 * enforces access on every request.
 *
 *   <RequireAccess href="/dashboard/admins">...</RequireAccess>
 */
export default function RequireAccess({ href, children }: { href: string; children: ReactNode }) {
  const { user } = useAuth();
  const router = useRouter();
  const isAllowed = !!user && canAccess(user, href);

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
