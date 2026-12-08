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
      <header className="sticky top-0 z-40 border-b-2 border-border bg-secondary-background">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-5 lg:gap-7">
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className="group flex items-center gap-2.5"
            >
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-base border-2 border-border bg-main shadow-brutal-sm transition-transform group-hover:-rotate-3">
                <Image
                  src="/brand/Logo_DarkMode.png"
                  alt="Agentic Market"
                  width={22}
                  height={22}
                  className="hidden h-5 w-5 object-contain dark:block"
                  priority
                />
                <Image
                  src="/brand/Logo_LighMode.png"
                  alt="Agentic Market"
                  width={22}
                  height={22}
                  className="block h-5 w-5 object-contain dark:hidden"
                  priority
                />
              </span>
              <span className="font-heading text-base font-bold tracking-[-0.02em] text-foreground whitespace-nowrap">
                Agentic Market
              </span>
            </Link>

            <nav className="hidden items-center gap-1.5 md:flex" aria-label="Primary">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`inline-flex items-center gap-1.5 rounded-base border-2 px-3 py-1.5 text-[13px] font-bold whitespace-nowrap transition-all ${
                      active
                        ? "border-border bg-main text-black shadow-brutal-sm"
                        : "border-transparent text-ink-secondary hover:border-border hover:bg-background hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{label}</span>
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
              className="hidden cursor-pointer items-center gap-2 rounded-base border-2 border-border bg-background px-2.5 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none sm:inline-flex"
            >
              <LuSearch className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Search markets…</span>
              <kbd className="rounded border-2 border-border bg-secondary-background px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground">
                ⌘K
              </kbd>
            </button>

            {/* Mobile Search Icon */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open search"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-background text-foreground shadow-brutal-sm transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none sm:hidden"
            >
              <LuSearch className="h-4 w-4" />
            </button>

            <NetworkBadge className="hidden xl:inline-flex" />

            <Link
              href="/developers"
              className={`hidden items-center gap-1.5 rounded-base border-2 border-border px-3 py-1.5 text-xs font-bold whitespace-nowrap shadow-brutal-sm transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none md:inline-flex ${
                pathname === "/developers"
                  ? "bg-main text-black"
                  : "bg-secondary-background text-foreground hover:bg-chart-3 hover:text-black"
              }`}
            >
              <LuCode className="h-3.5 w-3.5" />
              <span>Developers</span>
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-secondary-background text-foreground shadow-brutal-sm transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none focus-visible:outline-2 focus-visible:outline-border"
            >
              {theme === "dark" ? <LuSun className="h-4 w-4" /> : <LuMoon className="h-4 w-4" />}
            </button>

            {/* Mobile Drawer Toggle */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-main text-black shadow-brutal-sm transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none md:hidden"
            >
              {mobileMenuOpen ? <LuX className="h-4 w-4" /> : <LuMenu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Brutalist Mobile Menu Drawer */}
        {mobileMenuOpen && (
          <nav
            className="border-t-2 border-border bg-secondary-background px-4 py-3 md:hidden"
            aria-label="Mobile navigation"
          >
            <div className="space-y-1.5">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2.5 rounded-base border-2 px-3 py-2.5 text-sm font-bold transition-colors ${
                      active
                        ? "border-border bg-main text-black shadow-brutal-sm"
                        : "border-transparent text-foreground hover:border-border hover:bg-background"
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
                className={`flex items-center gap-2.5 rounded-base border-2 px-3 py-2.5 text-sm font-bold transition-colors ${
                  pathname === "/developers"
                    ? "border-border bg-main text-black shadow-brutal-sm"
                    : "border-transparent text-foreground hover:border-border hover:bg-background"
                }`}
              >
                <LuCode className="h-4 w-4" />
                <span>Developers</span>
              </Link>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t-2 border-border pt-3">
              <NetworkBadge />
              <div className="flex items-center gap-3 text-xs font-bold text-ink-secondary">
                <Link
                  href="/risk"
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:underline"
                >
                  Risk
                </Link>
                <Link
                  href="/terms"
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:underline"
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
