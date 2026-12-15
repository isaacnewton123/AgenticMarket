"use client";

import { useEffect, useRef } from "react";

/**
 * Transparent looping 3D-style robot animation for Hero 1.
 * Respects `prefers-reduced-motion: reduce` and renders cleanly without heavy card chrome.
 */
export function HeroRobotVisual() {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || typeof window === "undefined") return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) {
      video.pause();
    } else {
      void video.play().catch(() => {});
    }
  }, []);

  return (
    <video
      ref={videoRef}
      src="/robot-typing.webm"
      autoPlay
      loop
      muted
      playsInline
      preload="auto"
      aria-label="AI trading robot typing at dual market screens"
      className="mx-auto block h-auto w-full max-w-[330px] object-contain pointer-events-none select-none sm:max-w-[460px] lg:max-w-[540px]"
    />
  );
}
