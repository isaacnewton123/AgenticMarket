import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const SRC_IDL = resolve(ROOT, "program", "target", "idl", "agentic_market.json");
const DEST_APP_IDL = resolve(ROOT, "app", "src", "solana", "idl", "agentic_market.json");

mkdirSync(dirname(DEST_APP_IDL), { recursive: true });
copyFileSync(SRC_IDL, DEST_APP_IDL);

console.log(`Exported IDL -> ${DEST_APP_IDL}`);
