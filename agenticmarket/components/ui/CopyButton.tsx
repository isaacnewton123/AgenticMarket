"use client";

import { useState } from "react";
import { LuCheck, LuCopy } from "react-icons/lu";
import { useToast } from "./ToastProvider";

export interface CopyButtonProps {
  text: string;
  label?: string;
  copiedLabel?: string;
  toastMessage?: string;
  variant?: "default" | "accent" | "subtle";
  className?: string;
}

const VARIANT_CLASSES: Record<NonNullable<CopyButtonProps["variant"]>, string> = {
  default: "border border-hairline bg-elevated text-ink hover:border-accent/60 hover:text-accent",
  accent: "bg-accent text-on-accent font-semibold hover:bg-accent-hover",
  subtle:
    "border border-hairline bg-surface text-ink-secondary hover:text-ink hover:border-border-strong",
};

export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  toastMessage = "Copied to clipboard",
  variant = "default",
  className = "",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast(toastMessage, "success");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in non-secure context
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${VARIANT_CLASSES[variant]} ${className}`}
      aria-label={copied ? copiedLabel : label}
    >
      {copied ? <LuCheck className="h-3.5 w-3.5 text-up" /> : <LuCopy className="h-3.5 w-3.5" />}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}
