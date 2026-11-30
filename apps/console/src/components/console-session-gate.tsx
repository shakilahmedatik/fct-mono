"use client";

import { fetchSessionUser } from "@repo/api-client/session-user";
import { SessionGate } from "@repo/ui";
import type * as React from "react";

export function ConsoleSessionGate({ children }: { children: React.ReactNode }) {
  return <SessionGate probe={fetchSessionUser}>{children}</SessionGate>;
}
