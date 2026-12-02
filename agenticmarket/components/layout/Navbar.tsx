"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LuCircleCheck,
  LuCode,
  LuMoon,
  LuSun,
  LuTrendingUp,
  LuTrophy,
  LuWallet,
} from "react-icons/lu";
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

  return (
    <header className="sticky top-0 z-40 border-b border-hairline bg-canvas/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-8">
          <Link href="/" className="group flex items-center gap-2.5">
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
          <Link
            href="/developers"
            className={`hidden items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors sm:inline-flex ${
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
        </div>
      </div>

      <nav
        className="flex items-center gap-1 overflow-x-auto border-t border-hairline px-4 py-2 md:hidden"
        aria-label="Mobile navigation"
      >
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
                active ? "bg-elevated text-accent" : "text-ink-secondary"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </Link>
          );
        })}
        <Link
          href="/developers"
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
            pathname === "/developers" ? "bg-elevated text-accent" : "text-ink-muted"
          }`}
        >
          <LuCode className="h-3.5 w-3.5" />
          <span>Developers</span>
        </Link>
      </nav>
    </header>
  );
}
