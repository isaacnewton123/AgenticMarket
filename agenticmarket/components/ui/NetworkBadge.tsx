import { cn } from "../../lib/utils";

export interface NetworkMeta {
  chainId: string;
  label: string;
  dotClass: string;
}

export function resolveNetworkMeta(rawChainId?: string): NetworkMeta {
  const normalized = (rawChainId ?? "devnet").trim().toLowerCase();
  if (normalized === "localnet" || normalized === "31337") {
    return {
      chainId: "localnet",
      label: "Solana Localnet",
      dotClass: "bg-accent",
    };
  }
  if (normalized === "mainnet-beta" || normalized === "mainnet" || normalized === "56") {
    return {
      chainId: "mainnet-beta",
      label: "Solana Mainnet",
      dotClass: "bg-up",
    };
  }
  return {
    chainId: "devnet",
    label: "Solana Devnet",
    dotClass: "bg-accent",
  };
}

export function NetworkBadge({ className }: { className?: string }) {
  const network = resolveNetworkMeta(process.env.NEXT_PUBLIC_CHAIN_ID);

  return (
    <span
      title={`Chain ID ${network.chainId}`}
      className={cn(
        "inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-base border-2 border-border bg-chart-3 px-2.5 py-1 font-mono text-[11px] font-bold text-black whitespace-nowrap shadow-brutal-sm",
        className,
      )}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full border border-black ${network.dotClass}`} />
      <span>{network.label}</span>
    </span>
  );
}
