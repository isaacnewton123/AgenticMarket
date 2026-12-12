"use client";

import { Claude, Cursor, Gemini, Grok, GrokBot, MCP, Muse, OpenAI, OpenClaw } from "@lobehub/icons";
import WalletCoinbase from "@web3icons/react/icons/wallets/WalletCoinbase";
import WalletPhantom from "@web3icons/react/icons/wallets/WalletPhantom";

export type AiBrandKey =
  | "muse"
  | "claude"
  | "grok"
  | "grok-bot"
  | "cursor"
  | "openai"
  | "openclaw"
  | "mcp"
  | "phantom"
  | "coinbase"
  | "gemini";

interface AiBrandIconProps {
  brand: AiBrandKey;
  size?: number;
  className?: string;
}

/**
 * Renders official AI brand marks from `@lobehub/icons` and wallet marks from
 * `@web3icons/react` inside a client boundary so Server Components compose cleanly.
 */
export function AiBrandIcon({ brand, size = 20, className }: AiBrandIconProps) {
  const wrapperClass = `inline-flex shrink-0 items-center justify-center ${className ?? ""}`;

  switch (brand) {
    case "muse":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <Muse size={size} />
        </span>
      );
    case "claude":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <Claude.Color size={size} />
        </span>
      );
    case "grok":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <Grok size={size} />
        </span>
      );
    case "grok-bot":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <GrokBot size={size} />
        </span>
      );
    case "cursor":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <Cursor size={size} />
        </span>
      );
    case "openai":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <OpenAI size={size} />
        </span>
      );
    case "openclaw":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <OpenClaw.Color size={size} />
        </span>
      );
    case "mcp":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <MCP size={size} />
        </span>
      );
    case "gemini":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <Gemini.Color size={size} />
        </span>
      );
    case "phantom":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <WalletPhantom size={size} variant="branded" />
        </span>
      );
    case "coinbase":
      return (
        <span className={wrapperClass} aria-hidden="true">
          <WalletCoinbase size={size} variant="branded" />
        </span>
      );
  }
}
