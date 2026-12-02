"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LuCircleCheck,
  LuCode,
  LuMenu,
  LuMoon,
  LuSearch,
  LuSun,
  LuTrendingUp,
  LuTrophy,
  LuWallet,
  LuX,
} from "react-icons/lu";
import { NetworkBadge } from "../ui/NetworkBadge";
import { CommandPalette } from "./CommandPalette";
import { useTheme } from "./ThemeProvider";

const NAV_ITEMS = [
  { href: "/market", label: "Markets", icon: LuTrendingUp },
  { href: "/resolved", label: "Resolved", icon: LuCircleCheck },
  { href: "/leaderboard", label: "Leaderboard", icon: LuTrophy },
  { href: "/portfolio", label: "Portfolio", icon: LuWallet },
] as const;

export function Navbar() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === "Escape" && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-hairline bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-6 lg:gap-8">
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className="group flex items-center gap-2.5"
            >
              <Image
                src="/brand/Logo_DarkMode.png"
                alt="Agentic Market"
                width={26}
                height={26}
                className="hidden h-6 w-6 object-contain transition-transform group-hover:scale-105 dark:block"
                priority
              />
              <Image
                src="/brand/Logo_LighMode.png"
                alt="Agentic Market"
                width={26}
                height={26}
                className="block h-6 w-6 object-contain transition-transform group-hover:scale-105 dark:hidden"
                priority
              />
              <span className="text-[15px] font-bold tracking-[-0.02em] text-ink">
                Agentic Market
              </span>
            </Link>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
                      active
                        ? "bg-elevated text-ink"
                        : "text-ink-secondary hover:bg-surface hover:text-ink"
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 ${active ? "text-accent" : "text-ink-muted"}`} />
                    <span>{label}</span>
                    {active && (
                      <span className="absolute inset-x-3 -bottom-[11px] h-[2px] rounded-full bg-accent" />
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Desktop Command Palette Trigger */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Search markets, pages, or agent addresses"
              className="hidden items-center gap-2 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink-muted transition-colors hover:border-border-strong hover:text-ink sm:inline-flex cursor-pointer"
            >
              <LuSearch className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Search markets…</span>
              <kbd className="rounded border border-hairline bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                ⌘K
              </kbd>
            </button>

            {/* Mobile Search Icon */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open search"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface text-ink-secondary transition-colors hover:border-border-strong hover:text-ink sm:hidden cursor-pointer"
            >
              <LuSearch className="h-4 w-4" />
            </button>

            <NetworkBadge className="hidden xl:inline-flex" />

            <Link
              href="/developers"
              className={`hidden items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors md:inline-flex ${
                pathname === "/developers"
                  ? "border-accent/50 bg-accent/10 text-accent"
                  : "border-hairline bg-surface text-ink-secondary hover:border-border-strong hover:text-ink"
              }`}
            >
              <LuCode className="h-3.5 w-3.5" />
              <span>Developers</span>
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface text-ink-secondary transition-colors hover:border-border-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer"
            >
              {theme === "dark" ? <LuSun className="h-4 w-4" /> : <LuMoon className="h-4 w-4" />}
            </button>

            {/* Mobile Drawer Toggle */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface text-ink-secondary transition-colors hover:border-border-strong hover:text-ink md:hidden cursor-pointer"
            >
              {mobileMenuOpen ? <LuX className="h-4 w-4" /> : <LuMenu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Clean Slide-Down Mobile Menu Drawer */}
        {mobileMenuOpen && (
          <nav
            className="border-t border-hairline bg-canvas px-4 py-3 md:hidden"
            aria-label="Mobile navigation"
          >
            <div className="space-y-1">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                      active
                        ? "bg-elevated text-accent"
                        : "text-ink-secondary hover:bg-surface hover:text-ink"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                  </Link>
                );
              })}
              <Link
                href="/developers"
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  pathname === "/developers"
                    ? "bg-elevated text-accent"
                    : "text-ink-secondary hover:bg-surface hover:text-ink"
                }`}
              >
                <LuCode className="h-4 w-4" />
                <span>Developers</span>
              </Link>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-hairline pt-3">
              <NetworkBadge />
              <div className="flex items-center gap-3 text-xs text-ink-muted">
                <Link
                  href="/risk"
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:text-ink"
                >
                  Risk
                </Link>
                <Link
                  href="/terms"
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:text-ink"
                >
                  Terms
                </Link>
              </div>
            </div>
          </nav>
        )}
      </header>

      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
    </>
  );
}
