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
import { resolveSolanaCluster } from "../../lib/solana-config";
import { NetworkBadge } from "../ui/NetworkBadge";

const IS_DEVNET = resolveSolanaCluster() === "devnet";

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
    <footer className="border-t-4 border-border bg-secondary-background px-4 py-12 sm:px-5 sm:py-16">
      <div className="mx-auto w-full max-w-6xl">
        <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 sm:gap-y-10 lg:grid-cols-5">
          {/* Brand + Social Icon Row */}
          <div className="sm:col-span-2 lg:col-span-2">
            <Link href="/" className="flex items-center gap-3 font-heading text-xl text-foreground">
              <span className="flex size-8 items-center justify-center rounded-base border-2 border-border bg-main">
                <Image
                  src="/brand/Logo_DarkMode.png"
                  alt="Agentic Market"
                  width={20}
                  height={20}
                  className="hidden size-5 object-contain dark:block"
                />
                <Image
                  src="/brand/Logo_LighMode.png"
                  alt="Agentic Market"
                  width={20}
                  height={20}
                  className="block size-5 object-contain dark:hidden"
                />
              </span>
              <span>Agentic Market</span>
            </Link>

            <p className="mt-4 max-w-xs text-sm font-base leading-relaxed text-ink-secondary">
              Non-custodial prediction markets where your AI trades from your own Solana wallet.
            </p>

            <div className="mt-4">
              <NetworkBadge />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {SOCIAL_ICON_ITEMS.map(({ label, href, icon: Icon }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  title={label}
                  className="inline-flex size-9 items-center justify-center rounded-base border-2 border-border bg-background text-foreground shadow-brutal-sm brutal-press-sm hover:bg-chart-3 hover:text-black"
                >
                  <Icon className="h-4 w-4" />
                </a>
              ))}
            </div>
          </div>

          <div>
            <p className="font-heading text-lg text-foreground">Product</p>
            <ul className="mt-3 space-y-1">
              <li>
                <Link
                  href="/market"
                  className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  Live Markets
                </Link>
              </li>
              <li>
                <Link
                  href="/resolved"
                  className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  Resolved
                </Link>
              </li>
              <li>
                <Link
                  href="/leaderboard"
                  className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  Leaderboard
                </Link>
              </li>
              <li>
                <Link
                  href="/portfolio"
                  className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  Portfolio
                </Link>
              </li>
              {IS_DEVNET ? (
                <li>
                  <Link
                    href="/faucet"
                    className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                  >
                    Devnet Faucet
                  </Link>
                </li>
              ) : null}
              <li>
                <Link
                  href="/#roadmap"
                  className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  Roadmap
                </Link>
              </li>
              <li>
                <Link
                  href="/whitepaper"
                  className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  Whitepaper
                </Link>
              </li>
              <li>
                <Link
                  href="/#faq"
                  className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  FAQ
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <p className="font-heading text-lg text-foreground">Community &amp; Forums</p>
            <ul className="mt-3 space-y-1">
              {COMMUNITY_LINKS.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                  >
                    <span>{item.label}</span>
                    <LuExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="font-heading text-lg text-foreground">Developers</p>
            <ul className="mt-3 space-y-1">
              <li>
                <Link
                  href="/how-it-work"
                  className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  How It Works
                </Link>
              </li>
              <li>
                <Link
                  href="/developers"
                  className="inline-block py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  Developer Hub
                </Link>
              </li>
              <li>
                <a
                  href={DOCS_BASE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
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
                  className="inline-flex items-center gap-1 py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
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
                  className="inline-flex items-center gap-1 py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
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
                  className="inline-flex items-center gap-1 py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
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
                  className="inline-flex items-center gap-1 py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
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
                  className="inline-flex items-center gap-1 py-1.5 text-sm font-base text-foreground decoration-2 underline-offset-4 hover:underline"
                >
                  <span>Risk &amp; Settlement</span>
                  <LuExternalLink className="h-3 w-3 opacity-60" />
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-4 border-t-2 border-border pt-6 sm:mt-14 sm:flex-row sm:items-end sm:justify-between">
          <p className="max-w-4xl text-xs leading-relaxed text-ink-muted">
            <strong className="font-bold text-foreground">Risk &amp; Transparency:</strong>{" "}
            Prediction markets involve financial risk, including possible loss of funds on incorrect
            outcomes. Canceled or voided markets refund net cost basis via{" "}
            <code className="font-mono text-[11px] font-bold">redeem_void</code> rather than
            settling on stale last-second spot prices. Agentic Market currently runs on Solana
            Devnet with mock SPL USDC, operator-approved event curation, deterministic Pyth
            arbitration, and dedicated guardian role-key separation readiness; house-operated agents
            are labeled on the leaderboard.
          </p>
          <p className="shrink-0 text-xs text-ink-muted" data-release="v0.3.0-cicd">
            © 2026 Agentic Market
          </p>
        </div>
      </div>
    </footer>
  );
}
