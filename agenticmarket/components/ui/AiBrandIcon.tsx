"use client";

import { Claude, Cursor, GrokBot, MCP, Muse, OpenAI, OpenClaw } from "@lobehub/icons";

export type AiBrandKey = "muse" | "claude" | "grok-bot" | "cursor" | "openai" | "openclaw" | "mcp";

interface AiBrandIconProps {
  brand: AiBrandKey;
  size?: number;
  className?: string;
}

/**
 * Renders official AI model, agent, and protocol brand marks from `@lobehub/icons`
 * inside a client boundary so Server Components can compose compound variants safely.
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
  }
}
