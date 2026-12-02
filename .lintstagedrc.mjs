export default {
  // Solidity formatting check (runs only on project .sol files, never vendored contract/lib/)
  "contract/{src,test,script}/**/*.sol": (files) => {
    const quoted = files.map((f) => `"${f}"`).join(" ");
    return [`forge fmt --root contract --check ${quoted}`];
  },

  // TypeScript / JavaScript / JSON formatting & linting via Biome
  "*.{ts,tsx,js,jsx,mjs,cjs,json}": (files) => {
    const filtered = files.filter((f) => !f.replace(/\\/g, "/").includes("/contract/lib/"));
    if (filtered.length === 0) return [];
    const quoted = filtered.map((f) => `"${f}"`).join(" ");
    return [`bunx biome check --write --no-errors-on-unmatched ${quoted}`];
  },
};
