import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import Image from "next/image";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://agenticmarket.fun";
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "https://api.agenticmarket.fun";

export const baseOptions: BaseLayoutProps = {
  nav: {
    title: (
      <span className="inline-flex items-center gap-2 font-bold tracking-tight">
        <Image
          src="/brand/Logo_DarkMode.png"
          alt="Agentic Market"
          width={22}
          height={22}
          className="hidden h-5.5 w-5.5 object-contain dark:block"
        />
        <Image
          src="/brand/Logo_LighMode.png"
          alt="Agentic Market"
          width={22}
          height={22}
          className="block h-5.5 w-5.5 object-contain dark:hidden"
        />
        <span>Agentic Market Docs</span>
      </span>
    ),
    url: "/",
  },
  links: [
    {
      text: "Markets App",
      url: SITE_URL,
      external: true,
    },
    {
      text: "Scalar API Reference",
      url: `${API_URL}/docs`,
      external: true,
    },
    {
      text: "Legal & Terms",
      url: "/legal/terms-of-service",
    },
  ],
};
