"use client";

import { Google, Nvidia } from "@lobehub/icons";
import Image from "next/image";
import { useState } from "react";
import { GiGoldBar } from "react-icons/gi";
import { LuTrendingUp } from "react-icons/lu";
import { inferMarketIconKey } from "../../lib/share";
import type { MarketCategory, MarketIconKey } from "../../lib/types";
import { TokenBadgeIcon } from "../ui/TokenBadgeIcon";

const SIZE_CLASS = {
  sm: "h-8 w-8 rounded-base border-2 border-border shadow-brutal-sm",
  md: "h-10 w-10 rounded-base border-2 border-border shadow-brutal-sm",
  lg: "h-12 w-12 rounded-base border-2 border-border shadow-brutal-sm",
} as const;

const GLYPH_SIZE = {
  sm: "h-4.5 w-4.5",
  md: "h-5.5 w-5.5",
  lg: "h-6.5 w-6.5",
} as const;

interface MarketIconProps {
  iconKey?: MarketIconKey;
  imageUrl?: string;
  category?: MarketCategory;
  marketType?: number;
  title?: string;
  size?: "sm" | "md" | "lg";
}

function renderEmblem(key: MarketIconKey, glyphClass: string) {
  switch (key) {
    case "btc":
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#F7931A]">
          <TokenBadgeIcon symbol="btc" variant="mono" className={`${glyphClass} text-white`} />
        </div>
      );

    case "eth":
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#4F46E5]">
          <TokenBadgeIcon symbol="eth" variant="mono" className={`${glyphClass} text-white`} />
        </div>
      );

    case "sol":
    case "crypto":
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#141414]">
          <TokenBadgeIcon symbol="sol" variant="branded" className={glyphClass} />
        </div>
      );

    case "usdc":
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#2775CA]">
          <TokenBadgeIcon symbol="usdc" variant="mono" className={`${glyphClass} text-white`} />
        </div>
      );

    case "gold":
    case "commodities":
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#F59E0B] text-[#451A03]">
          <GiGoldBar className={glyphClass} aria-hidden="true" />
        </div>
      );

    case "usd-idr":
    case "forex":
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[#0F766E] leading-none text-white">
          <span className="font-mono text-[9px] font-bold tracking-tight">USD</span>
          <span className="font-mono text-[9px] font-bold tracking-tight text-[#A7F3D0]">IDR</span>
        </div>
      );

    case "nvda":
      return (
        <div className="flex h-full w-full items-center justify-center bg-white">
          <Nvidia.Color size="72%" />
        </div>
      );

    case "googl":
      return (
        <div className="flex h-full w-full items-center justify-center bg-white">
          <Google.Color size="68%" />
        </div>
      );

    case "stocks":
    case "macro":
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#0284C7] text-white">
          <LuTrendingUp className={glyphClass} aria-hidden="true" />
        </div>
      );

    case "football":
    case "sports":
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#0D9488] text-white">
          <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
            <circle cx="12" cy="12" r="8.2" stroke="currentColor" strokeWidth="1.9" />
            <polygon
              points="12,7.6 15.5,10.2 14.2,14.3 9.8,14.3 8.5,10.2"
              fill="currentColor"
              fillOpacity="0.9"
            />
            <path
              d="M12 7.6V4M15.5 10.2l3.8-1.2M14.2 14.3l2.3 3.2M9.8 14.3l-2.3 3.2M8.5 10.2L4.7 9"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </div>
      );

    case "esports":
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#7C3AED] text-white">
          <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
            <path
              d="M6.8 8.2h10.4a3.8 3.8 0 0 1 3.7 3l.6 3.4a2.4 2.4 0 0 1-4.1 2l-1.9-1.9H8.5l-1.9 1.9a2.4 2.4 0 0 1-4.1-2l.6-3.4a3.8 3.8 0 0 1 3.7-3z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path
              d="M8.5 10.5v3M7 12h3"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <circle cx="15.4" cy="11.2" r="0.9" fill="currentColor" />
            <circle cx="17.2" cy="12.8" r="0.9" fill="currentColor" />
          </svg>
        </div>
      );

    default:
      return (
        <div className="flex h-full w-full items-center justify-center bg-main text-black">
          <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
            <path
              d="M12 3.5L20 8v8l-8 4.5L4 16V8l8-4.5z"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
            <path d="M12 8.2l3.4 2v3.6L12 15.8l-3.4-2v-3.6l3.4-2z" fill="currentColor" />
          </svg>
        </div>
      );
  }
}

export function MarketIcon({
  iconKey,
  imageUrl,
  category,
  marketType,
  title,
  size = "md",
}: MarketIconProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedKey = inferMarketIconKey({ iconKey, category, marketType, title });

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-hairline shadow-xs ${SIZE_CLASS[size]}`}
      aria-hidden="true"
    >
      {imageUrl && !imgFailed ? (
        <Image
          src={imageUrl}
          alt=""
          fill
          unoptimized
          onError={() => setImgFailed(true)}
          className="object-cover"
        />
      ) : (
        renderEmblem(resolvedKey, GLYPH_SIZE[size])
      )}
    </div>
  );
}
