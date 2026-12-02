export interface NetworkMeta {
  chainId: number;
  label: string;
  dotClass: string;
}

export function resolveNetworkMeta(rawChainId?: string): NetworkMeta {
  const parsed = Number(rawChainId ?? "97");
  if (parsed === 31337) {
    return {
      chainId: 31337,
      label: "Local Anvil",
      dotClass: "bg-accent",
    };
  }
  if (parsed === 56) {
    return {
      chainId: 56,
      label: "BSC Mainnet",
      dotClass: "bg-up",
    };
  }
  return {
    chainId: 97,
    label: "BSC Testnet",
    dotClass: "bg-accent",
  };
}

export function NetworkBadge({ className = "" }: { className?: string }) {
  const network = resolveNetworkMeta(process.env.NEXT_PUBLIC_CHAIN_ID);

  return (
    <span
      title={`Chain ID ${network.chainId}`}
      className={`inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-2.5 py-1 font-mono text-[11px] font-medium text-ink-secondary ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${network.dotClass}`} />
      <span>{network.label}</span>
    </span>
  );
}
