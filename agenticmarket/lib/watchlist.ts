"use client";

import { useCallback, useSyncExternalStore } from "react";

export const WATCHLIST_STORAGE_KEY = "agenticmarket:watchlist:v1";

const EMPTY_WATCHLIST: readonly string[] = [];
const listeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cachedIds: readonly string[] = EMPTY_WATCHLIST;

export function normalizeMarketId(id: string): string {
  return id.trim().toLowerCase();
}

export function parseWatchlistJson(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const normalized = normalizeMarketId(item);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      result.push(normalized);
    }
    return result;
  } catch {
    return [];
  }
}

export function serializeWatchlist(ids: readonly string[]): string {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const id of ids) {
    const normalized = normalizeMarketId(id);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    unique.push(normalized);
  }
  return JSON.stringify(unique);
}

export function isWatchlisted(ids: readonly string[], marketId: string): boolean {
  const target = normalizeMarketId(marketId);
  if (!target) return false;
  return ids.some((id) => normalizeMarketId(id) === target);
}

export function toggleWatchlistId(
  ids: readonly string[],
  marketId: string,
): { nextIds: string[]; added: boolean } {
  const target = normalizeMarketId(marketId);
  if (!target) {
    return { nextIds: [...ids], added: false };
  }
  const exists = isWatchlisted(ids, target);
  if (exists) {
    return {
      nextIds: ids.filter((id) => normalizeMarketId(id) !== target),
      added: false,
    };
  }
  return {
    nextIds: [target, ...ids.filter((id) => normalizeMarketId(id) !== target)],
    added: true,
  };
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === WATCHLIST_STORAGE_KEY || e.key === null) {
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

function getClientSnapshot(): readonly string[] {
  try {
    const raw = window.localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedIds;
    }
    cachedRaw = raw;
    cachedIds = parseWatchlistJson(raw);
    return cachedIds;
  } catch {
    return EMPTY_WATCHLIST;
  }
}

function getServerSnapshot(): readonly string[] {
  return EMPTY_WATCHLIST;
}

function notifyAll() {
  for (const listener of listeners) {
    listener();
  }
}

export function useWatchlist() {
  const ids = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);

  const toggle = useCallback((marketId: string): boolean => {
    const current = getClientSnapshot();
    const { nextIds, added } = toggleWatchlistId(current, marketId);
    const serialized = serializeWatchlist(nextIds);
    try {
      window.localStorage.setItem(WATCHLIST_STORAGE_KEY, serialized);
      cachedRaw = serialized;
      cachedIds = nextIds;
    } catch {
      // Storage quota or private mode
    }
    notifyAll();
    return added;
  }, []);

  const has = useCallback((marketId: string) => isWatchlisted(ids, marketId), [ids]);

  return {
    ids,
    count: ids.length,
    has,
    toggle,
  };
}
