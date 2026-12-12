"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  LuBookOpen,
  LuCircleCheck,
  LuDroplets,
  LuMenu,
  LuMoon,
  LuSearch,
  LuSun,
  LuTrendingUp,
  LuTrophy,
  LuWallet,
  LuX,
} from "react-icons/lu";
import { resolveSolanaCluster } from "../../lib/solana-config";
import { BrutalScrollProgress, ensureGsapPlugins } from "../ui/BrutalMotion";
import { NetworkBadge } from "../ui/NetworkBadge";
import { CommandPalette } from "./CommandPalette";
import { useTheme } from "./ThemeProvider";

const BASE_NAV_ITEMS = [
  { href: "/market", label: "Markets", icon: LuTrendingUp },
  { href: "/resolved", label: "Resolved", icon: LuCircleCheck },
  { href: "/leaderboard", label: "Leaderboard", icon: LuTrophy },
  { href: "/portfolio", label: "Portfolio", icon: LuWallet },
] as const;

const IS_DEVNET = resolveSolanaCluster() === "devnet";

const NAV_ITEMS = IS_DEVNET
  ? ([...BASE_NAV_ITEMS, { href: "/faucet", label: "Faucet", icon: LuDroplets }] as const)
  : BASE_NAV_ITEMS;

export function Navbar() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  ensureGsapPlugins();

  useGSAP(
    () => {
      if (!mobileMenuOpen || !drawerRef.current) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      gsap.from(drawerRef.current, {
        y: -8,
        opacity: 0.75,
        duration: 0.2,
        ease: "power2.out",
        clearProps: "transform,opacity",
      });
      const items = drawerRef.current.querySelectorAll("a");
      if (items.length > 0) {
        gsap.from(items, {
          x: -6,
          opacity: 0.7,
          duration: 0.2,
          stagger: 0.025,
          ease: "power2.out",
          clearProps: "transform,opacity",
        });
      }
    },
    { dependencies: [mobileMenuOpen], scope: drawerRef },
  );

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
      <header className="sticky top-0 z-40 border-b-4 border-border bg-secondary-background">
        <BrutalScrollProgress />
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-5">
          <Link
            href="/"
            onClick={() => setMobileMenuOpen(false)}
            className="group flex shrink-0 items-center gap-2 font-heading text-base font-bold text-foreground whitespace-nowrap sm:gap-2.5 sm:text-lg lg:gap-3 lg:text-xl"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-main transition-transform group-hover:-rotate-3">
              <Image
                src="/brand/Logo_DarkMode.png"
                alt="Agentic Market"
                width={20}
                height={20}
                className="hidden size-5 object-contain dark:block"
                priority
              />
              <Image
                src="/brand/Logo_LighMode.png"
                alt="Agentic Market"
                width={20}
                height={20}
                className="block size-5 object-contain dark:hidden"
                priority
              />
            </span>
            <span>Agentic Market</span>
          </Link>

          <nav
            className="hidden items-center gap-3.5 text-xs font-base md:flex lg:gap-6 lg:text-sm"
            aria-label="Primary"
          >
            {NAV_ITEMS.map(({ href, label }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`whitespace-nowrap decoration-2 underline-offset-4 transition-colors hover:underline ${
                    active ? "font-heading text-foreground underline" : "text-foreground"
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 lg:gap-3">
            {/* Desktop Command Palette Trigger */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Search markets, pages, or agent addresses"
              className="hidden h-9 cursor-pointer items-center gap-2 rounded-base border-2 border-border bg-background px-3 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm lg:inline-flex"
            >
              <LuSearch className="h-3.5 w-3.5" />
              <span>Search markets…</span>
              <kbd className="rounded border-2 border-border bg-secondary-background px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground">
                ⌘K
              </kbd>
            </button>

            {/* Mobile & Tablet Search Icon */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open search"
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-background text-foreground shadow-brutal-sm brutal-press-sm lg:hidden"
            >
              <LuSearch className="h-4 w-4" />
            </button>

            <NetworkBadge className="hidden xl:inline-flex" />

            <Link
              href="/how-it-work"
              className={`hidden h-9 items-center gap-1.5 rounded-base border-2 border-border px-2.5 text-xs font-heading whitespace-nowrap shadow-shadow brutal-press md:inline-flex lg:px-3 lg:text-sm ${
                pathname === "/how-it-work"
                  ? "bg-chart-3 text-black"
                  : "bg-main text-main-foreground"
              }`}
            >
              <LuBookOpen className="h-3.5 w-3.5" />
              <span>How It Works</span>
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-secondary-background text-foreground shadow-brutal-sm brutal-press-sm focus-visible:outline-2 focus-visible:outline-border"
            >
              {theme === "dark" ? <LuSun className="h-4 w-4" /> : <LuMoon className="h-4 w-4" />}
            </button>

            {/* Mobile Drawer Toggle */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-secondary-background text-foreground shadow-brutal-sm brutal-press-sm md:hidden"
            >
              {mobileMenuOpen ? <LuX className="h-4 w-4" /> : <LuMenu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Brutalist Mobile Menu Drawer */}
        {mobileMenuOpen && (
          <div
            ref={drawerRef}
            className="border-t-4 border-border bg-secondary-background md:hidden"
          >
            <nav
              className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-4 sm:px-5"
              aria-label="Mobile navigation"
            >
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2.5 rounded-base border-2 px-3 py-2 text-sm font-base transition-colors ${
                      active
                        ? "border-border bg-main font-heading text-black shadow-brutal-sm"
                        : "border-transparent text-foreground hover:bg-background"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                  </Link>
                );
              })}
              <Link
                href="/how-it-work"
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2.5 rounded-base border-2 px-3 py-2 text-sm font-base transition-colors ${
                  pathname === "/how-it-work"
                    ? "border-border bg-main font-heading text-black shadow-brutal-sm"
                    : "border-transparent text-foreground hover:bg-background"
                }`}
              >
                <LuBookOpen className="h-4 w-4" />
                <span>How It Works</span>
              </Link>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t-2 border-border pt-3">
                <NetworkBadge />
                <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-ink-secondary">
                  <Link
                    href="/#roadmap"
                    onClick={() => setMobileMenuOpen(false)}
                    className="hover:underline"
                  >
                    Roadmap
                  </Link>
                  <Link
                    href="/whitepaper"
                    onClick={() => setMobileMenuOpen(false)}
                    className="hover:underline"
                  >
                    Whitepaper
                  </Link>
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
          </div>
        )}
      </header>

      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
    </>
  );
}
