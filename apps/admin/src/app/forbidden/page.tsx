import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { SignOutButton } from "../../components/sign-out-button";

export const metadata = { title: "Access denied — First Cup Admin" };

/**
 * 403 page for signed-in users who lack the role or permission for a page.
 *
 * Sending them to `/login?reason=forbidden` instead caused a loop: the login
 * page saw a valid session and redirected straight back.
 */
export default function ForbiddenPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <ShieldAlert aria-hidden="true" className="h-10 w-10 text-destructive" />
      <h1 className="text-2xl font-semibold">Access denied</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Your account does not have permission to view this page. Ask an administrator if you think
        this is a mistake.
      </p>
      <div className="flex gap-2">
        <Link
          href="/dashboard"
          className="inline-flex h-10 items-center rounded-md border border-border px-4 text-sm font-medium hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Back to dashboard
        </Link>
        <SignOutButton label="Sign in as someone else" />
      </div>
    </main>
  );
}
