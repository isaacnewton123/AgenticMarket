"use client";

import { useEffect, useRef, useState } from "react";
import { FaTelegram, FaXTwitter } from "react-icons/fa6";
import { LuCheck, LuCopy, LuFileText, LuShare2 } from "react-icons/lu";
import {
  buildMarketShareSummary,
  buildMarketShareUrl,
  buildTelegramShareUrl,
  buildXShareUrl,
} from "../../lib/share";
import type { PriceScaleString } from "../../lib/types";
import { useToast } from "../ui/ToastProvider";

interface ShareMarketButtonProps {
  marketId: string;
  title: string;
  outcomes: [string, string];
  spotPrices: [PriceScaleString, PriceScaleString];
  variant?: "button" | "icon";
}

export function ShareMarketButton({
  marketId,
  title,
  outcomes,
  spotPrices,
  variant = "button",
}: ShareMarketButtonProps) {
  const [open, setOpen] = useState(false);
  const [copiedMode, setCopiedMode] = useState<"link" | "summary" | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const getShareUrl = () =>
    buildMarketShareUrl(
      marketId,
      typeof window !== "undefined" ? window.location.origin : undefined,
    );

  const copyText = async (text: string, mode: "link" | "summary") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      toast(mode === "link" ? "Market link copied" : "Market summary copied", "success");
      setTimeout(() => setCopiedMode(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOpen((prev) => !prev);
  };

  const handleNativeShare = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = getShareUrl();
    const text = buildMarketShareSummary({ title, outcomes, spotPrices, url });
    try {
      await navigator.share({ title, text, url });
      setOpen(false);
    } catch {
      // User canceled share sheet
    }
  };

  const url = getShareUrl();
  const xHref = buildXShareUrl({ title, outcomes, spotPrices, url });
  const tgHref = buildTelegramShareUrl({ title, outcomes, spotPrices, url });
  const summaryText = buildMarketShareSummary({ title, outcomes, spotPrices, url });
  const supportsNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div ref={containerRef} className="relative inline-flex">
      {variant === "icon" ? (
        <button
          type="button"
          onClick={handleToggle}
          aria-label="Share market"
          title="Share market"
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-secondary-background text-foreground transition-colors hover:bg-main hover:text-black"
        >
          {copiedMode ? (
            <LuCheck className="h-3.5 w-3.5 text-up" />
          ) : (
            <LuShare2 className="h-3.5 w-3.5" />
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={handleToggle}
          aria-expanded={open}
          className="inline-flex w-fit max-w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 py-1.5 text-xs font-bold text-foreground whitespace-nowrap shadow-brutal-sm brutal-press"
        >
          {copiedMode ? (
            <>
              <LuCheck className="h-3.5 w-3.5 text-up" />
              <span className="text-up">Copied!</span>
            </>
          ) : (
            <>
              <LuShare2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </>
          )}
        </button>
      )}

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden rounded-base border-2 border-border bg-secondary-background p-1.5 shadow-shadow"
        >
          <button
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void copyText(url, "link");
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-elevated cursor-pointer"
          >
            {copiedMode === "link" ? (
              <LuCheck className="h-3.5 w-3.5 text-up" />
            ) : (
              <LuCopy className="h-3.5 w-3.5 text-ink-muted" />
            )}
            <span>{copiedMode === "link" ? "Link Copied!" : "Copy Link"}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void copyText(summaryText, "summary");
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-elevated cursor-pointer"
          >
            {copiedMode === "summary" ? (
              <LuCheck className="h-3.5 w-3.5 text-up" />
            ) : (
              <LuFileText className="h-3.5 w-3.5 text-ink-muted" />
            )}
            <span>{copiedMode === "summary" ? "Summary Copied!" : "Copy Market Summary"}</span>
          </button>

          <div className="my-1 border-t border-hairline" />

          <button
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              window.open(xHref, "_blank", "noopener,noreferrer");
              setOpen(false);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-elevated cursor-pointer"
          >
            <FaXTwitter className="h-3.5 w-3.5 text-ink-muted" />
            <span>Share on X</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              window.open(tgHref, "_blank", "noopener,noreferrer");
              setOpen(false);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-elevated cursor-pointer"
          >
            <FaTelegram className="h-3.5 w-3.5 text-ink-muted" />
            <span>Share on Telegram</span>
          </button>

          {supportsNativeShare && (
            <>
              <div className="my-1 border-t border-hairline" />
              <button
                type="button"
                role="menuitem"
                onClick={handleNativeShare}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-elevated cursor-pointer"
              >
                <LuShare2 className="h-3.5 w-3.5 text-ink-muted" />
                <span>More Share Options</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
