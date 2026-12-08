export default {
  // TypeScript / JavaScript / JSON formatting & linting via Biome
  "*.{ts,tsx,js,jsx,mjs,cjs,json}": (files) => {
    const filtered = files.filter((f) => {
      const normalized = f.replace(/\\/g, "/");
      return !normalized.includes("/program/target/") && !normalized.includes("/.source/");
    });
    if (filtered.length === 0) return [];
    const quoted = filtered.map((f) => `"${f}"`).join(" ");
    return [`bunx biome check --write --no-errors-on-unmatched ${quoted}`];
  },
};
