"use client";

import Image from "next/image";
import { useState } from "react";
import { inferMarketIconKey } from "../../lib/share";
import type { MarketCategory, MarketIconKey } from "../../lib/types";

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
        <div className="flex h-full w-full items-center justify-center bg-[#F7931A] text-white">
          <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
            <path
              d="M9.2 5.2v2.1M13.2 5.2v2.1M9.2 16.7v2.1M13.2 16.7v2.1M7.5 7.3h6.3c1.6 0 2.7.9 2.7 2.2 0 1.1-.7 1.9-1.8 2.1 1.4.2 2.3 1.1 2.3 2.4 0 1.6-1.3 2.7-3.2 2.7H7.5M9.5 7.3v9.4M9.5 11.7h4.1"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      );

    case "eth":
    case "crypto":
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#4F46E5] text-white">
          <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
            <path
              d="M12 3.2L6.4 12.1 12 15.4l5.6-3.3L12 3.2z"
              fill="currentColor"
              fillOpacity="0.92"
            />
            <path
              d="M12 16.9L6.4 13.6 12 21l5.6-7.4-5.6 3.3z"
              fill="currentColor"
              fillOpacity="0.65"
            />
          </svg>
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
