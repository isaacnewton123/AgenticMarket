"use client";

import { useState } from "react";
import { LuCheck, LuCopy, LuTerminal } from "react-icons/lu";
import { buildAgentSetupPrompt } from "../../lib/agent-setup";
import { useToast } from "../ui/ToastProvider";

interface AgentSetupCopyButtonProps {
  label?: string;
  className?: string;
}

export function AgentSetupCopyButton({
  label = "Setup AI Agent",
  className = "",
}: AgentSetupCopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  async function handleCopy() {
    const origin = typeof window !== "undefined" ? window.location.origin : undefined;
    const prompt = buildAgentSetupPrompt(origin);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      toast(
        "Setup prompt copied! Paste it into your AI Agent (Claude, Cursor, Codex, or Agentic Wallet).",
        "success",
      );
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard API unavailable in non-secure context
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? "Copied AI agent setup prompt" : "Copy 1-click AI agent setup prompt"}
      className={`inline-flex items-center gap-2 rounded-xl border border-hairline bg-surface px-6 py-3.5 text-base font-semibold text-ink transition-colors hover:border-accent/60 hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer ${className}`}
    >
      {copied ? (
        <>
          <LuCheck className="h-4 w-4 text-up" />
          <span>Copied Setup Prompt</span>
        </>
      ) : (
        <>
          <LuTerminal className="h-4 w-4 text-accent" />
          <span>{label}</span>
          <LuCopy className="h-3.5 w-3.5 text-ink-muted" />
        </>
      )}
    </button>
  );
}
