interface MiniSparklineProps {
  points?: number[];
  width?: number;
  height?: number;
}

/**
 * Pure-SVG lightweight trend sparkline for market cards (zero canvas overhead).
 * Colored emerald when trending up, rose when trending down, neutral slate when flat.
 */
export function MiniSparkline({ points, width = 64, height = 24 }: MiniSparklineProps) {
  const series = points && points.length >= 2 ? points : [50, 50];
  const first = series[0] ?? 50;
  const last = series[series.length - 1] ?? 50;
  const delta = last - first;

  const strokeColor =
    delta > 0.3 ? "var(--up)" : delta < -0.3 ? "var(--down)" : "var(--foreground)";

  const minVal = Math.min(...series);
  const maxVal = Math.max(...series);
  const pad = 2.5;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const range = Math.max(maxVal - minVal, 6);
  const mid = (minVal + maxVal) / 2;

  const coords = series.map((val, idx) => {
    const x = pad + (idx / Math.max(series.length - 1, 1)) * innerW;
    const normalized = (val - (mid - range / 2)) / range;
    const y = pad + innerH - Math.min(Math.max(normalized, 0), 1) * innerH;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });

  const linePath = coords.map(([x, y], idx) => `${idx === 0 ? "M" : "L"}${x},${y}`).join(" ");

  const lastPt = coords[coords.length - 1];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {lastPt && <circle cx={lastPt[0]} cy={lastPt[1]} r="2.2" fill={strokeColor} />}
    </svg>
  );
}
