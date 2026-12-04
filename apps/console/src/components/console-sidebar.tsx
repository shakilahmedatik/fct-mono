"use client";

import { authClient } from "@repo/api-client";
import { isBillingEnabled } from "@repo/shared-types/entitlements";
import {
  Badge,
  Button,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarItem,
  SidebarNav,
  ThemeToggle,
} from "@repo/ui";
import {
  Coffee,
  CreditCard,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Shield,
  Sliders,
  X,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { webUrl } from "../lib/config";
import { initialsFor, useProfile } from "../lib/use-profile";

export function ConsoleSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const { profile, isLoading, error: profileError } = useProfile();

  // The plan badge is derived from the signed-in account, never hard-coded.
  const billingEnabled = isBillingEnabled();
  const planLabel = billingEnabled ? (profile?.plan ?? "FREE").toUpperCase() : "EARLY ACCESS";

  // Close mobile drawer on route change
  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Handle Escape key for mobile drawer
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && mobileOpen) {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  const navLinks = [
    {
      href: "/dashboard",
      label: "Today's Digest",
      icon: <LayoutDashboard className="h-4 w-4" />,
      active: pathname === "/dashboard" || pathname === "/",
    },
    {
      href: "/preferences",
      label: "Preferences",
      icon: <Sliders className="h-4 w-4" />,
      active: pathname.startsWith("/preferences"),
    },
    ...(billingEnabled
      ? [
          {
            href: "/billing",
            label: "Subscription",
            icon: <CreditCard className="h-4 w-4" />,
            active: pathname.startsWith("/billing"),
            badge: <Badge variant="success">{planLabel}</Badge>,
          },
        ]
      : []),
    {
      href: "/security",
      label: "Security & Sessions",
      icon: <Shield className="h-4 w-4" />,
      active: pathname.startsWith("/security"),
    },
  ];

  const handleNavigate = (href: string) => {
    setMobileOpen(false);
    router.push(href);
  };

  const handleSignOut = async () => {
    try {
      await authClient.signOut();
    } catch {
      // Best-effort sign out fallback
    } finally {
      router.push("/login");
    }
  };

  const BrandLogo = (
    <div className="flex items-center gap-2.5 font-bold tracking-tight text-lg">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent border border-accent/20 shadow-xs">
        <Coffee className="h-5 w-5" />
      </div>
      <span>
        First Cup <span className="text-accent">Console</span>
      </span>
    </div>
  );

  const UserProfile = (
    <div className="min-w-0 space-y-3">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="h-8 w-8 shrink-0 rounded-full bg-accent/20 text-accent flex items-center justify-center font-bold text-xs border border-accent/30">
            {initialsFor(profile?.name)}
          </div>
          <div className="min-w-0 text-xs">
            <div className="truncate font-semibold text-foreground">
              {profile?.name ?? (isLoading ? "Loading…" : "Signed out")}
            </div>
            <div className="truncate text-muted-foreground">
              {profile?.persona ?? profile?.role ?? "Subscriber"}
            </div>
          </div>
        </div>
        <Badge variant="success" className="shrink-0">
          {planLabel}
        </Badge>
      </div>

      {profileError && (
        <p className="text-[11px] text-destructive" role="alert">
          {profileError}
        </p>
      )}

      {/* Stacked rather than `justify-between`: the segmented control needs the
          full content width or it overflows the `w-64` panel. */}
      <div className="flex min-w-0 flex-col gap-2 border-t border-border pt-3">
        <span className="text-xs text-muted-foreground font-medium">Theme</span>
        <ThemeToggle variant="segmented" className="w-full" />
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-1 text-xs">
        <a
          href={webUrl("/")}
          target="_blank"
          rel="noreferrer"
          className="flex min-w-0 items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors"
        >
          <span className="truncate">Marketing Site</span>
          <ExternalLink className="h-3 w-3 shrink-0" />
        </a>
        <button
          type="button"
          onClick={handleSignOut}
          className="flex shrink-0 cursor-pointer items-center gap-1 text-muted-foreground hover:text-destructive transition-colors"
        >
          <LogOut className="h-3 w-3 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-border bg-card/80 px-4 backdrop-blur-md">
        <a
          href="/dashboard"
          onClick={(e) => {
            e.preventDefault();
            handleNavigate("/dashboard");
          }}
          className="cursor-pointer"
        >
          {BrandLogo}
        </a>
        <div className="flex items-center gap-2">
          <ThemeToggle variant="cycle" />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            className="p-2 cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </header>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="fixed inset-0 bg-background/80 backdrop-blur-sm transition-opacity"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside
            id="mobile-drawer"
            className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-border bg-card p-6 flex flex-col justify-between shadow-2xl animate-in slide-in-from-left duration-200"
          >
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                {BrandLogo}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close menu"
                  className="p-1.5 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <SidebarNav>
                {navLinks.map((item) => (
                  <SidebarItem
                    key={item.href}
                    href={item.href}
                    active={item.active}
                    icon={item.icon}
                    badge={item.badge}
                    onClick={(e) => {
                      e.preventDefault();
                      handleNavigate(item.href);
                    }}
                  >
                    {item.label}
                  </SidebarItem>
                ))}
              </SidebarNav>
            </div>

            <div className="pt-6 border-t border-border">{UserProfile}</div>
          </aside>
        </div>
      )}

      {/* Desktop Responsive Sidebar */}
      <Sidebar className="hidden h-screen w-64 shrink-0 md:sticky md:top-0 md:flex">
        <SidebarHeader className="px-6 py-5">
          <a
            href="/dashboard"
            onClick={(e) => {
              e.preventDefault();
              handleNavigate("/dashboard");
            }}
            className="cursor-pointer"
          >
            {BrandLogo}
          </a>
        </SidebarHeader>

        <SidebarContent className="px-4 py-4">
          <SidebarNav>
            {navLinks.map((item) => (
              <SidebarItem
                key={item.href}
                href={item.href}
                active={item.active}
                icon={item.icon}
                badge={item.badge}
                onClick={(e) => {
                  e.preventDefault();
                  handleNavigate(item.href);
                }}
              >
                {item.label}
              </SidebarItem>
            ))}
          </SidebarNav>
        </SidebarContent>

        <SidebarFooter className="p-4">{UserProfile}</SidebarFooter>
      </Sidebar>
    </>
  );
}
