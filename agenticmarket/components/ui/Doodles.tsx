import type { SVGProps } from "react";

/**
 * Hand-drawn ink SVG doodle accents (stars, squiggles, arrows, underlines).
 * Always decorative (`aria-hidden="true"`), never placed behind body copy.
 */
export function DoodleStar({
  className = "",
  fill = "#FACC00",
  ...props
}: SVGProps<SVGSVGElement> & { fill?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className} {...props}>
      <path
        d="M32 4L38.8 22.2L58 24.5L43.2 37.2L47.8 56L32 45.8L16.2 56L20.8 37.2L6 24.5L25.2 22.2L32 4Z"
        fill={fill}
        stroke="#000000"
        strokeWidth="3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DoodleFourPointStar({
  className = "",
  fill = "#5294FF",
  ...props
}: SVGProps<SVGSVGElement> & { fill?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className} {...props}>
      <path
        d="M32 3C35 20 44 29 61 32C44 35 35 44 32 61C29 44 20 35 3 32C20 29 29 20 32 3Z"
        fill={fill}
        stroke="#000000"
        strokeWidth="3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DoodleSquiggle({
  className = "",
  stroke = "currentColor",
  ...props
}: SVGProps<SVGSVGElement> & { stroke?: string }) {
  return (
    <svg viewBox="0 0 180 24" fill="none" aria-hidden="true" className={className} {...props}>
      <path
        className="brutal-draw-path"
        d="M4 14C18 4 30 22 44 12C58 2 70 20 84 11C98 2 110 20 124 11C138 2 150 20 164 11C170 7 174 9 176 12"
        stroke={stroke}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DoodleUnderline({
  className = "",
  stroke = "#5294FF",
  ...props
}: SVGProps<SVGSVGElement> & { stroke?: string }) {
  return (
    <svg
      viewBox="0 0 220 18"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path
        className="brutal-draw-path"
        d="M3 12C48 4 112 3 217 9"
        stroke="#000000"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <path
        className="brutal-draw-path"
        d="M3 10C48 2 112 1 217 7"
        stroke={stroke}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function DoodleArrow({
  className = "",
  stroke = "currentColor",
  ...props
}: SVGProps<SVGSVGElement> & { stroke?: string }) {
  return (
    <svg viewBox="0 0 100 44" fill="none" aria-hidden="true" className={className} {...props}>
      <path
        className="brutal-draw-path"
        d="M6 34C24 12 56 10 86 22"
        stroke={stroke}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        className="brutal-draw-path"
        d="M74 11L90 23L72 30"
        stroke={stroke}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
