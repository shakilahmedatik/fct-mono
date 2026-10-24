"use client";

import type * as React from "react";
import { ProfileProvider } from "../lib/use-profile";
import { ConsoleSidebar } from "./console-sidebar";

export interface ConsoleShellProps {
  children: React.ReactNode;
}

/**
 * Authenticated console chrome.
 *
 * Rendered only by the `(app)` route group layout, which has already verified
 * the session server- and client-side. The `/login` special case that used to
 * live here is gone: the sign-in route sits outside this group, so the sidebar
 * can no longer leak onto the login page.
 */
export function ConsoleShell({ children }: ConsoleShellProps) {
  return (
    <ProfileProvider>
      <div className="flex min-h-screen w-full flex-col bg-background text-foreground antialiased md:flex-row">
        <ConsoleSidebar />
        <main className="max-w-5xl flex-1 overflow-y-auto p-6 md:p-10">{children}</main>
      </div>
    </ProfileProvider>
  );
}
