"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

/**
 * Adapted from ekmas/neobrutalism-components (MIT).
 * Hard rule: badges always auto-size cleanly (`w-fit max-w-full whitespace-nowrap shrink-0`).
 */
const badgeVariants = cva(
  "inline-flex w-fit max-w-full shrink-0 items-center justify-center gap-1.5 rounded-base border-2 border-border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap leading-tight select-none [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "bg-main text-black",
        neutral: "bg-secondary-background text-foreground",
        yellow: "bg-chart-3 text-black",
        up: "bg-chart-4 text-black",
        down: "bg-chart-2 text-white",
        purple: "bg-chart-5 text-white",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

function Badge({
  className,
  variant,
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    render,
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props,
    ),
    state: {
      slot: "badge",
      variant: variant ?? "neutral",
    },
  });
}

export { Badge, badgeVariants };
