# Storefront Neobrutalism Blue Theme (`agenticmarket/`)

> Internal implementation reference for the Phase 3B visual overhaul (`feat/doodle-neobrutalism-theme`).

## Design References Studied

- **Design Documentation:** [`neobrutalism.dev/docs`](https://www.neobrutalism.dev/docs) (Introduction, Installation, Button, Card, Badge, Input, Table, Dialog).
- **Palette & Theme Tokens (`blue.json`):** `https://neobrutalism.dev/r/styling/blue.json` — defines the canonical light canvas (`hsl(214, 95%, 93%)`), crisp white panel surface (`oklch(100% 0 0)`), electric blue primary accent (`hsl(217, 100%, 66%)` / `#5294FF`), zero-blur solid ink offset shadows (`4px 4px 0px 0px #000000`), `5px` base radius, and chart/badge accent colors (`#5294FF`, `#FF4D50`, `#FACC00`, `#05E17A`, `#7A83FF`).
- **Home Page Reference (`saas-landing.json`):** `https://neobrutalism.dev/r/saas-landing.json` — maps to the Home page (`agenticmarket/app/page.tsx`): framed brutalist grid hero with tilted sticker badge, doodle underline/stars, hard-shadow CTAs, live orderboard window panel, 3-card protocol feature strip, yellow stat strip (`SecurityStatsStrip`), 2x2 milestone cards (`RoadmapSection`), accordion FAQ cards, and bold blue closing CTA banner.
- **App Surfaces Reference (`dashboard.json`):** `https://neobrutalism.dev/r/dashboard.json` — maps to `/market`, `/market/[id]`, `/portfolio`, `/agents/[address]`, `/leaderboard`, `/resolved`, and `/developers`: KPI `StatGrid` rows, bordered chart/filter panels, chunky market cards, brutalist quote panel, and bordered data tables.

## Component Source & Animation

- **Component Library:** Adapted from [`ekmas/neobrutalism-components`](https://github.com/ekmas/neobrutalism-components) (MIT) via `@base-ui/react`, `class-variance-authority`, `clsx`, and `tailwind-merge`, using `react-icons/lu` icons (`lucide-react` is prohibited in `agenticmarket/`).
- **Animation:** Free `gsap` (`gsap/ScrollTrigger`) in [`agenticmarket/components/ui/BrutalMotion.tsx`](../../agenticmarket/components/ui/BrutalMotion.tsx) with React Strict Mode `gsap.context()` cleanup and `prefers-reduced-motion: reduce` bypasses.

## Token & Primitive File Locations

- **CSS Variables & Tailwind v4 `@theme inline`:** [`agenticmarket/app/globals.css`](../../agenticmarket/app/globals.css) (`:root` + `.dark`)
- **Typography & Shell:** [`agenticmarket/app/layout.tsx`](../../agenticmarket/app/layout.tsx) (`Space Grotesk` headings/body + `Geist Mono` numbers/addresses) and [`agenticmarket/components/layout/ThemeProvider.tsx`](../../agenticmarket/components/layout/ThemeProvider.tsx) (light default, dark toggle preserved)
- **Primitives, Doodles & Motion:** `agenticmarket/components/ui/{button,card,badge,input,table,dialog,Doodles,BrutalMotion,StatusBadge,NetworkBadge,LiveStreamBadge,PageHeader,CopyButton,ToastProvider}.tsx`
