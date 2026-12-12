"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useRef, useState } from "react";
import { LuCheck, LuCopy, LuTerminal } from "react-icons/lu";
import { buildAgentSetupPrompt } from "../../lib/agent-setup";
import { cn } from "../../lib/utils";
import { ensureGsapPlugins } from "../ui/BrutalMotion";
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
  const btnRef = useRef<HTMLButtonElement>(null);
  const { toast } = useToast();
  ensureGsapPlugins();

  useGSAP(
    () => {
      if (!copied || !btnRef.current) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      gsap.fromTo(
        btnRef.current,
        { scale: 0.97 },
        { scale: 1, duration: 0.24, ease: "power2.out", clearProps: "transform" },
      );
    },
    { dependencies: [copied], scope: btnRef },
  );

  async function handleCopy() {
    const origin = typeof window !== "undefined" ? window.location.origin : undefined;
    const prompt = buildAgentSetupPrompt(origin);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      toast(
        "Setup prompt copied! Paste it into your AI Agent (Gemini Spark, Claude, Muse, Grok Bot, Cursor, or ChatGPT).",
        "success",
      );
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard API unavailable in non-secure context
    }
  }

  return (
    <button
      ref={btnRef}
      type="button"
      onClick={handleCopy}
      aria-label={copied ? "Copied AI agent setup prompt" : "Copy 1-click AI agent setup prompt"}
      className={cn(
        "inline-flex min-h-11 w-fit max-w-full cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-secondary-background px-5 font-heading text-sm font-bold text-foreground whitespace-nowrap shadow-shadow brutal-press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border sm:px-8",
        copied && "bg-chart-4 text-black",
        className,
      )}
    >
      {copied ? (
        <>
          <LuCheck className="h-4 w-4 text-black" />
          <span>Copied Setup Prompt</span>
        </>
      ) : (
        <>
          <LuTerminal className="h-4 w-4 shrink-0" />
          <span>{label}</span>
          <LuCopy className="h-3.5 w-3.5 shrink-0 opacity-75" />
        </>
      )}
    </button>
  );
}
