"use client";

import { useState } from "react";
import { LuCheck, LuCopy, LuTerminal } from "react-icons/lu";
import { buildAgentSetupPrompt } from "../../lib/agent-setup";
import { cn } from "../../lib/utils";
import { useToast } from "../ui/ToastProvider";

interface AgentSetupCopyButtonProps {
  label?: string;
  className?: string;
}

export function AgentSetupCopyButton({
  label = "Setup AI Agent",
  className,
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
      className={cn(
        "inline-flex h-10 w-fit max-w-full cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-secondary-background px-5 font-heading text-sm font-bold text-foreground whitespace-nowrap shadow-shadow brutal-press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border sm:h-11 sm:px-8",
        className,
      )}
    >
      {copied ? (
        <>
          <LuCheck className="h-4 w-4 text-up" />
          <span>Copied Setup Prompt</span>
        </>
      ) : (
        <>
          <LuTerminal className="h-4 w-4 text-main" />
          <span>{label}</span>
          <LuCopy className="h-3.5 w-3.5 text-ink-muted" />
        </>
      )}
    </button>
  );
}
