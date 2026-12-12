"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useRef, useState } from "react";
import { LuCheck, LuCopy } from "react-icons/lu";
import { cn } from "../../lib/utils";
import { ensureGsapPlugins } from "./BrutalMotion";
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
    "border-2 border-border bg-secondary-background text-foreground shadow-brutal-sm brutal-press-sm",
  accent:
    "border-2 border-border bg-main text-black font-bold shadow-brutal-sm brutal-press-sm hover:bg-accent-hover",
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
  const btnRef = useRef<HTMLButtonElement>(null);
  const { toast } = useToast();
  ensureGsapPlugins();

  useGSAP(
    () => {
      if (!copied || !btnRef.current) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      gsap.fromTo(
        btnRef.current,
        { scale: 0.96 },
        { scale: 1, duration: 0.22, ease: "power2.out", clearProps: "transform" },
      );
    },
    { dependencies: [copied], scope: btnRef },
  );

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
      ref={btnRef}
      type="button"
      onClick={handleCopy}
      className={cn(
        "inline-flex min-h-9 w-fit max-w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-base px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border",
        copied && "bg-chart-4 text-black",
        !copied && VARIANT_CLASSES[variant],
        copied && "border-2 border-border shadow-brutal-sm",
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
