export default {
  // Solidity formatting check (runs only when .sol files are staged)
  "contract/**/*.sol": (files) => {
    const quoted = files.map((f) => `"${f}"`).join(" ");
    return [`forge fmt --check ${quoted}`];
  },

  // TypeScript / JavaScript / JSON formatting & linting via Biome
  "*.{ts,tsx,js,jsx,mjs,cjs,json}": (files) => {
    const quoted = files.map((f) => `"${f}"`).join(" ");
    return [`bunx biome check --write --no-errors-on-unmatched ${quoted}`];
  },
};
