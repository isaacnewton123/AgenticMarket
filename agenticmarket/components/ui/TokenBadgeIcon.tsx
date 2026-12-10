import TokenBTC from "@web3icons/react/icons/tokens/TokenBTC";
import TokenETH from "@web3icons/react/icons/tokens/TokenETH";
import TokenSOL from "@web3icons/react/icons/tokens/TokenSOL";
import TokenUSDC from "@web3icons/react/icons/tokens/TokenUSDC";

export type SupportedTokenSymbol = "btc" | "eth" | "sol" | "usdc";

interface TokenBadgeIconProps {
  symbol: SupportedTokenSymbol;
  size?: number | string;
  variant?: "branded" | "mono" | "background";
  className?: string;
}

/**
 * Renders an official per-token icon imported individually from `@web3icons/react`
 * so Next.js tree-shakes unused icons out of the bundle.
 */
export function TokenBadgeIcon({
  symbol,
  size = 18,
  variant = "branded",
  className,
}: TokenBadgeIconProps) {
  switch (symbol) {
    case "btc":
      return (
        <TokenBTC
          size={size}
          variant={variant}
          className={`shrink-0 ${className ?? ""}`}
          aria-hidden="true"
        />
      );
    case "eth":
      return (
        <TokenETH
          size={size}
          variant={variant}
          className={`shrink-0 ${className ?? ""}`}
          aria-hidden="true"
        />
      );
    case "sol":
      return (
        <TokenSOL
          size={size}
          variant={variant}
          className={`shrink-0 ${className ?? ""}`}
          aria-hidden="true"
        />
      );
    case "usdc":
      return (
        <TokenUSDC
          size={size}
          variant={variant}
          className={`shrink-0 ${className ?? ""}`}
          aria-hidden="true"
        />
      );
  }
}
