import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  IndexedRedemption,
  IndexedTrade,
  MarketCategory,
  MarketIconKey,
  MarketRulesJson,
} from "./store.ts";

export interface PersistedMetadataRecord {
  rulesHash: `0x${string}`;
  title: string;
  category: MarketCategory;
  iconKey?: MarketIconKey;
  imageUrl?: string;
  assetSymbol?: string;
  outcomes: [string, string];
  rules: MarketRulesJson;
}

export class IndexerPersistence {
  private readonly db: Database;

  constructor(dbPath = ":memory:") {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath, { create: true });
    if (dbPath !== ":memory:") {
      this.db.run("PRAGMA journal_mode = WAL;");
      this.db.run("PRAGMA synchronous = NORMAL;");
    }
    this.migrate();
  }

  private migrate(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS processed_signatures (
        signature TEXT PRIMARY KEY,
        slot INTEGER NOT NULL,
        block_time INTEGER,
        processed_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS trades (
        event_key TEXT PRIMARY KEY,
        seq TEXT NOT NULL,
        tx_hash TEXT NOT NULL,
        market_id TEXT NOT NULL,
        trader TEXT NOT NULL,
        outcome INTEGER NOT NULL,
        is_buy INTEGER NOT NULL,
        collateral_units TEXT NOT NULL,
        shares_units TEXT NOT NULL,
        fee_units TEXT NOT NULL,
        price0_after TEXT NOT NULL,
        block_number TEXT NOT NULL,
        timestamp INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_trades_market ON trades (market_id, timestamp, block_number);
      CREATE INDEX IF NOT EXISTS idx_trades_trader ON trades (trader, timestamp, block_number);
      CREATE TABLE IF NOT EXISTS redemptions (
        event_key TEXT PRIMARY KEY,
        seq TEXT NOT NULL,
        tx_hash TEXT NOT NULL,
        market_id TEXT NOT NULL,
        trader TEXT NOT NULL,
        payout_units TEXT NOT NULL,
        is_void INTEGER NOT NULL,
        block_number TEXT NOT NULL,
        timestamp INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_redemptions_trader ON redemptions (trader, market_id);
      CREATE TABLE IF NOT EXISTS market_metadata (
        rules_hash TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        icon_key TEXT,
        image_url TEXT,
        asset_symbol TEXT,
        outcomes_json TEXT NOT NULL,
        rules_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  getMeta(key: string): string | null {
    const row = this.db
      .query<{ value: string }, [string]>("SELECT value FROM meta WHERE key = ?")
      .get(key);
    return row?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.db
      .query(
        "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, value);
  }

  getProcessedSignatures(): Set<string> {
    const rows = this.db
      .query<{ signature: string }, []>("SELECT signature FROM processed_signatures")
      .all();
    return new Set(rows.map((r) => r.signature));
  }

  recordTransactionEvents(params: {
    signature: string;
    slot: number;
    blockTime: number | null;
    trades: IndexedTrade[];
    redemptions: IndexedRedemption[];
  }): { insertedTrades: IndexedTrade[]; insertedRedemptions: IndexedRedemption[] } {
    const insertedTrades: IndexedTrade[] = [];
    const insertedRedemptions: IndexedRedemption[] = [];

    const tx = this.db.transaction(() => {
      const insertTrade = this.db.query(`
        INSERT OR IGNORE INTO trades (
          event_key, seq, tx_hash, market_id, trader, outcome, is_buy,
          collateral_units, shares_units, fee_units, price0_after, block_number, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const tr of params.trades) {
        const seqStr = (tr.seq ?? 0n).toString();
        const eventKey = `${tr.txHash}:${seqStr}`;
        const res = insertTrade.run(
          eventKey,
          seqStr,
          tr.txHash,
          tr.marketId.toLowerCase(),
          tr.trader,
          tr.outcome,
          tr.isBuy ? 1 : 0,
          tr.collateralUnits.toString(),
          tr.sharesUnits.toString(),
          tr.feeUnits.toString(),
          tr.price0After.toString(),
          tr.blockNumber.toString(),
          tr.timestamp,
        );
        if (res.changes > 0) {
          insertedTrades.push(tr);
        }
      }

      const insertRedeem = this.db.query(`
        INSERT OR IGNORE INTO redemptions (
          event_key, seq, tx_hash, market_id, trader, payout_units, is_void, block_number, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const rd of params.redemptions) {
        const seqStr = rd.seq.toString();
        const eventKey = `${rd.txHash}:${seqStr}`;
        const res = insertRedeem.run(
          eventKey,
          seqStr,
          rd.txHash,
          rd.marketId.toLowerCase(),
          rd.trader,
          rd.payoutUnits.toString(),
          rd.isVoid ? 1 : 0,
          rd.blockNumber.toString(),
          rd.timestamp,
        );
        if (res.changes > 0) {
          insertedRedemptions.push(rd);
        }
      }

      this.db
        .query(
          "INSERT OR IGNORE INTO processed_signatures (signature, slot, block_time, processed_at) VALUES (?, ?, ?, ?)",
        )
        .run(params.signature, params.slot, params.blockTime, Math.floor(Date.now() / 1000));
    });

    tx();
    return { insertedTrades, insertedRedemptions };
  }

  loadAllTrades(): IndexedTrade[] {
    const rows = this.db
      .query<
        {
          seq: string;
          tx_hash: string;
          market_id: string;
          trader: string;
          outcome: number;
          is_buy: number;
          collateral_units: string;
          shares_units: string;
          fee_units: string;
          price0_after: string;
          block_number: string;
          timestamp: number;
        },
        []
      >(
        `SELECT seq, tx_hash, market_id, trader, outcome, is_buy,
                collateral_units, shares_units, fee_units, price0_after, block_number, timestamp
         FROM trades
         ORDER BY timestamp ASC, CAST(block_number AS INTEGER) ASC, CAST(seq AS INTEGER) ASC`,
      )
      .all();

    return rows.map((r) => ({
      marketId: r.market_id as `0x${string}`,
      trader: r.trader,
      outcome: r.outcome,
      isBuy: r.is_buy === 1,
      collateralUnits: BigInt(r.collateral_units),
      sharesUnits: BigInt(r.shares_units),
      feeUnits: BigInt(r.fee_units),
      price0After: BigInt(r.price0_after),
      blockNumber: BigInt(r.block_number),
      timestamp: r.timestamp,
      txHash: r.tx_hash,
      seq: BigInt(r.seq),
    }));
  }

  loadAllRedemptions(): IndexedRedemption[] {
    const rows = this.db
      .query<
        {
          seq: string;
          tx_hash: string;
          market_id: string;
          trader: string;
          payout_units: string;
          is_void: number;
          block_number: string;
          timestamp: number;
        },
        []
      >(
        `SELECT seq, tx_hash, market_id, trader, payout_units, is_void, block_number, timestamp
         FROM redemptions
         ORDER BY timestamp ASC, CAST(block_number AS INTEGER) ASC, CAST(seq AS INTEGER) ASC`,
      )
      .all();

    return rows.map((r) => ({
      marketId: r.market_id as `0x${string}`,
      trader: r.trader,
      payoutUnits: BigInt(r.payout_units),
      isVoid: r.is_void === 1,
      blockNumber: BigInt(r.block_number),
      timestamp: r.timestamp,
      txHash: r.tx_hash,
      seq: BigInt(r.seq),
    }));
  }

  upsertMetadata(record: PersistedMetadataRecord): void {
    this.db
      .query(`
        INSERT INTO market_metadata (
          rules_hash, title, category, icon_key, image_url, asset_symbol, outcomes_json, rules_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(rules_hash) DO UPDATE SET
          title = excluded.title,
          category = excluded.category,
          icon_key = excluded.icon_key,
          image_url = excluded.image_url,
          asset_symbol = excluded.asset_symbol,
          outcomes_json = excluded.outcomes_json,
          rules_json = excluded.rules_json,
          updated_at = excluded.updated_at
      `)
      .run(
        record.rulesHash.toLowerCase(),
        record.title,
        record.category,
        record.iconKey ?? null,
        record.imageUrl ?? null,
        record.assetSymbol ?? null,
        JSON.stringify(record.outcomes),
        JSON.stringify(record.rules),
        Math.floor(Date.now() / 1000),
      );
  }

  loadAllMetadata(): PersistedMetadataRecord[] {
    const rows = this.db
      .query<
        {
          rules_hash: string;
          title: string;
          category: string;
          icon_key: string | null;
          image_url: string | null;
          asset_symbol: string | null;
          outcomes_json: string;
          rules_json: string;
        },
        []
      >(
        `SELECT rules_hash, title, category, icon_key, image_url, asset_symbol, outcomes_json, rules_json
         FROM market_metadata`,
      )
      .all();

    return rows.map((r) => ({
      rulesHash: r.rules_hash as `0x${string}`,
      title: r.title,
      category: r.category as MarketCategory,
      iconKey: (r.icon_key ?? undefined) as MarketIconKey | undefined,
      imageUrl: r.image_url ?? undefined,
      assetSymbol: r.asset_symbol ?? undefined,
      outcomes: JSON.parse(r.outcomes_json) as [string, string],
      rules: JSON.parse(r.rules_json) as MarketRulesJson,
    }));
  }

  close(): void {
    try {
      this.db.run("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
      // Non-WAL / in-memory DB
    }
    this.db.close();
  }
}
