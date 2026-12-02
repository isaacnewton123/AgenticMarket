import type { Hex } from "viem";

export type StreamEventType =
  | "market.created"
  | "price.updated"
  | "market.paused"
  | "market.proposed"
  | "market.disputed"
  | "market.finalized"
  | "market.voided";

export interface StreamEvent {
  type: StreamEventType;
  marketId: Hex;
  engine: "binary" | "multi";
  timestamp: number;
  data: Record<string, unknown>;
}

export type StreamListener = (event: StreamEvent) => void;

export class EventBus {
  private readonly listeners = new Set<StreamListener>();

  subscribe(listener: StreamListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: StreamEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Never allow a broken subscriber to interrupt indexing
      }
    }
  }

  subscriberCount(): number {
    return this.listeners.size;
  }
}
