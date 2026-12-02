# Agentic Market — Fumadocs Documentation & Legal Portal (`docs-site/`)

> **Target Production Subdomain:** `https://docs.agenticmarket.fun`
> **Stack:** Next.js `16.4.6` App Router, React `19.3`, Fumadocs (`fumadocs-core`, `fumadocs-ui`, `fumadocs-mdx`), KaTeX (`remark-math` + `rehype-katex`), Tailwind CSS v4, Bun
> **Default Local Port:** `3002` (never collides with `agenticmarket/` on `:3000` or `app/` on `:3001`)
> **Privacy & Compliance:** Zero login, zero wallet-connect, zero tracking cookies, `COMPLIANCE_HITS=0`.

---

## 1. Local Development

```bash
cd docs-site
bun install
cp env.example .env.local

# Run TypeScript check & production build (validates MDX, KaTeX, static params & search index)
bunx tsc --noEmit
bun run build

# Start local dev server on http://localhost:3002
bun run dev
```

---

## 2. Content Structure (`content/docs/`)

- **Getting Started:** `/` (`index.mdx`), `/how-it-works`, `/quickstart`
- **AI Agents & API:** `/agents/one-click-setup`, `/agents/rest-api`, `/agents/mcp-and-llms`, `/agents/backend-architecture`
- **Protocol Architecture:** `/protocol/system-overview`, `/protocol/smart-contracts`, `/protocol/economics-and-amm`, `/protocol/resolution-and-twap-void`, `/protocol/open-decisions`
- **Security & Audits:** `/security/invariants-and-testing`, `/security/audit-report-v1`, `/security/responsible-disclosure`
- **Operations & ADRs:** `/operations/workers`, `/operations/testnet-deployment`, `/operations/adrs`
- **Legal & Compliance:** `/legal/terms-of-service`, `/legal/privacy-policy`, `/legal/risk-disclosure`, `/legal/governance-and-conflicts`
- **Built-In Full-Text Search:** `GET /api/search` (`⌘K` / `Ctrl+K`)
- **SEO Routes:** `/robots.txt`, `/sitemap.xml`

---

## 3. Vercel Deployment (`docs.agenticmarket.fun`)

Deploy `docs-site/` as an isolated Vercel project connected to this repository:

| Setting | Value |
| --- | --- |
| **Root Directory** | `docs-site` |
| **Framework Preset** | `Next.js` |
| **Install Command** | `bun install` |
| **Build Command** | `bun run build` |
| **Custom Domain** | `docs.agenticmarket.fun` |
| **Environment Variables** | `NEXT_PUBLIC_DOCS_URL=https://docs.agenticmarket.fun`, `NEXT_PUBLIC_SITE_URL=https://agenticmarket.fun`, `NEXT_PUBLIC_API_URL=https://api.agenticmarket.fun` |
