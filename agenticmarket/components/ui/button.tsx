import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

/**
 * Adapted from ekmas/neobrutalism-components (MIT) with Neobrutalism Blue tokens.
 */
const buttonVariants = cva(
  cn(
    "group/button inline-flex cursor-pointer items-center justify-center gap-2 rounded-base font-heading font-bold whitespace-nowrap select-none transition-all duration-150",
    "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-55",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ),
  {
    variants: {
      variant: {
        default:
          "border-2 border-border bg-main text-main-foreground shadow-shadow hover:translate-x-1 hover:translate-y-1 hover:shadow-none active:translate-x-1 active:translate-y-1 active:shadow-none",
        neutral:
          "border-2 border-border bg-secondary-background text-foreground shadow-shadow hover:translate-x-1 hover:translate-y-1 hover:shadow-none active:translate-x-1 active:translate-y-1 active:shadow-none",
        yellow:
          "border-2 border-border bg-chart-3 text-black shadow-shadow hover:translate-x-1 hover:translate-y-1 hover:shadow-none active:translate-x-1 active:translate-y-1 active:shadow-none",
        up: "border-2 border-border bg-chart-4 text-black shadow-shadow hover:translate-x-1 hover:translate-y-1 hover:shadow-none active:translate-x-1 active:translate-y-1 active:shadow-none",
        down: "border-2 border-border bg-chart-2 text-white shadow-shadow hover:translate-x-1 hover:translate-y-1 hover:shadow-none active:translate-x-1 active:translate-y-1 active:shadow-none",
        noShadow: "border-2 border-border bg-main text-main-foreground",
        outline:
          "border-2 border-border bg-transparent text-foreground shadow-shadow hover:bg-secondary-background hover:translate-x-1 hover:translate-y-1 hover:shadow-none",
        ghost: "bg-transparent text-foreground hover:bg-elevated",
      },
      size: {
        default: "h-10 px-4 py-2 text-sm",
        xs: "h-7 gap-1 px-2.5 text-xs [&_svg]:size-3.5",
        sm: "h-9 px-3 text-xs",
        lg: "h-12 px-6 text-base",
        icon: "size-9",
        "icon-xs": "size-7 [&_svg]:size-3.5",
        "icon-sm": "size-8",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
