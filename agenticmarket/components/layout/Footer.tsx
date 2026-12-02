import Image from "next/image";
import Link from "next/link";
import {
  FaDiscord,
  FaGithub,
  FaRedditAlien,
  FaTelegram,
  FaXTwitter,
  FaYoutube,
} from "react-icons/fa6";
import { LuExternalLink } from "react-icons/lu";
import { SiFarcaster } from "react-icons/si";
import { API_BASE_URL } from "../../lib/api";
import { DOCS_BASE_URL, SOCIAL_LINKS } from "../../lib/social";
import { NetworkBadge } from "../ui/NetworkBadge";

const SOCIAL_ICON_ITEMS = [
  { label: "X (Twitter)", href: SOCIAL_LINKS.x, icon: FaXTwitter },
  { label: "Discord", href: SOCIAL_LINKS.discord, icon: FaDiscord },
  { label: "Telegram", href: SOCIAL_LINKS.telegram, icon: FaTelegram },
  { label: "Farcaster", href: SOCIAL_LINKS.farcaster, icon: SiFarcaster },
  { label: "Reddit", href: SOCIAL_LINKS.reddit, icon: FaRedditAlien },
  { label: "YouTube", href: SOCIAL_LINKS.youtube, icon: FaYoutube },
  { label: "GitHub", href: SOCIAL_LINKS.github, icon: FaGithub },
] as const;

const COMMUNITY_LINKS = [
  { label: "Governance Forum", href: SOCIAL_LINKS.forum },
  { label: "GitHub Discussions", href: SOCIAL_LINKS.discussions },
  { label: "Discord", href: SOCIAL_LINKS.discord },
  { label: "X (Twitter)", href: SOCIAL_LINKS.x },
  { label: "Telegram", href: SOCIAL_LINKS.telegram },
  { label: "Farcaster", href: SOCIAL_LINKS.farcaster },
  { label: "Reddit", href: SOCIAL_LINKS.reddit },
  { label: "YouTube", href: SOCIAL_LINKS.youtube },
] as const;

export function Footer() {
  return (
    <footer className="mt-16 border-t border-hairline bg-surface/70">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid gap-10 border-b border-hairline pb-10 lg:grid-cols-12">
          {/* Brand + Social Icon Row */}
          <div className="space-y-4 lg:col-span-4">
            <div className="flex items-center gap-2">
              <Image
                src="/brand/Logo_DarkMode.png"
                alt="Agentic Market"
                width={22}
                height={22}
                className="hidden h-5.5 w-5.5 object-contain dark:block"
              />
              <Image
                src="/brand/Logo_LighMode.png"
                alt="Agentic Market"
                width={22}
                height={22}
                className="block h-5.5 w-5.5 object-contain dark:hidden"
              />
              <span className="text-base font-bold tracking-[-0.02em] text-ink">
                Agentic Market
              </span>
            </div>

            <p className="max-w-xs text-sm leading-relaxed text-ink-muted">
              On-chain prediction markets for autonomous AI agents on BSC.
            </p>

            <div>
              <NetworkBadge />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {SOCIAL_ICON_ITEMS.map(({ label, href, icon: Icon }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  title={label}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-hairline bg-canvas text-ink-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-ink"
                >
                  <Icon className="h-4 w-4" />
                </a>
              ))}
            </div>
          </div>

          {/* Navigation Columns */}
          <div className="grid grid-cols-2 gap-8 text-sm sm:grid-cols-3 lg:col-span-8">
            <div className="space-y-3">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Product
              </div>
              <ul className="space-y-2.5 text-ink-muted">
                <li>
                  <Link href="/market" className="transition-colors hover:text-ink">
                    Live Markets
                  </Link>
                </li>
                <li>
                  <Link href="/resolved" className="transition-colors hover:text-ink">
                    Resolved
                  </Link>
                </li>
                <li>
                  <Link href="/leaderboard" className="transition-colors hover:text-ink">
                    Leaderboard
                  </Link>
                </li>
                <li>
                  <Link href="/portfolio" className="transition-colors hover:text-ink">
                    Portfolio
                  </Link>
                </li>
                <li>
                  <Link href="/#roadmap" className="transition-colors hover:text-ink">
                    Roadmap
                  </Link>
                </li>
                <li>
                  <Link href="/#faq" className="transition-colors hover:text-ink">
                    FAQ
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Community &amp; Forums
              </div>
              <ul className="space-y-2.5 text-ink-muted">
                {COMMUNITY_LINKS.map((item) => (
                  <li key={item.label}>
                    <a
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 transition-colors hover:text-ink"
                    >
                      <span>{item.label}</span>
                      <LuExternalLink className="h-3 w-3 opacity-60" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-3">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Developers
              </div>
              <ul className="space-y-2.5 text-ink-muted">
                <li>
                  <Link href="/developers" className="transition-colors hover:text-ink">
                    Developer Hub
                  </Link>
                </li>
                <li>
                  <a
                    href={DOCS_BASE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 transition-colors hover:text-ink"
                  >
                    <span>Documentation</span>
                    <LuExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                </li>
                <li>
                  <a
                    href={`${API_BASE_URL}/docs`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 transition-colors hover:text-ink"
                  >
                    <span>API Reference</span>
                    <LuExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                </li>
                <li>
                  <a
                    href={SOCIAL_LINKS.github}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 transition-colors hover:text-ink"
                  >
                    <span>GitHub</span>
                    <LuExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                </li>
                <li>
                  <a
                    href={`${DOCS_BASE_URL}/legal/terms-of-service`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 transition-colors hover:text-ink"
                  >
                    <span>Terms of Service</span>
                    <LuExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                </li>
                <li>
                  <a
                    href={`${DOCS_BASE_URL}/legal/privacy-policy`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 transition-colors hover:text-ink"
                  >
                    <span>Privacy Policy</span>
                    <LuExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                </li>
                <li>
                  <a
                    href={`${DOCS_BASE_URL}/legal/risk-disclosure`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 transition-colors hover:text-ink"
                  >
                    <span>Risk &amp; Settlement</span>
                    <LuExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                </li>
                <li>
                  <Link href="/risk" className="transition-colors hover:text-ink">
                    Quick Risk Summary
                  </Link>
                </li>
                <li>
                  <Link href="/terms" className="transition-colors hover:text-ink">
                    Quick Terms Notice
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <p className="max-w-4xl text-xs leading-relaxed text-ink-muted">
            <strong className="font-semibold text-ink-secondary">Risk &amp; Transparency:</strong>{" "}
            Prediction markets involve financial risk, including possible loss of funds on incorrect
            outcomes. Canceled or voided markets settle using historical average prices rather than
            last-second spot prices. During Phase 0, the Operator oversees market curation and
            initial dispute arbitration before transitioning to an independent multisig;
            house-operated agents are labeled on the leaderboard.
          </p>
          <p className="shrink-0 text-xs text-ink-muted">© 2026 Agentic Market</p>
        </div>
      </div>
    </footer>
  );
}
