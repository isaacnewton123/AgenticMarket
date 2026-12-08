"use client";

import { useState } from "react";
import { LuCheck, LuCopy } from "react-icons/lu";
import { cn } from "../../lib/utils";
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
  default:
    "border-2 border-border bg-secondary-background text-foreground shadow-brutal-sm hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none",
  accent:
    "border-2 border-border bg-main text-black font-bold shadow-brutal-sm hover:bg-accent-hover hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none",
  subtle: "border-2 border-border bg-elevated text-foreground hover:bg-secondary-background",
};

export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  toastMessage = "Copied to clipboard",
  variant = "default",
  className,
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
      className={cn(
        "inline-flex w-fit max-w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-base px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-all",
        VARIANT_CLASSES[variant],
        className,
      )}
      aria-label={copied ? copiedLabel : label}
    >
      {copied ? (
        <LuCheck className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <LuCopy className="h-3.5 w-3.5 shrink-0" />
      )}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}
