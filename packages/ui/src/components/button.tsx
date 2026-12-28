import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import { cn } from "cn";

const buttonVariants = cva(
  "inline-flex max-w-full min-w-11 items-center justify-center gap-2 rounded-lg border-[1.5px] border-transparent font-semibold disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-foreground",
        outline: "border-input hover:border-primary hover:text-primary",
        secondary: "bg-secondary hover:bg-accent",
        ghost: "hover:bg-accent",
        destructive:
          "bg-destructive text-primary-foreground hover:bg-foreground",
        link: "hover:text-primary underline underline-offset-4",
      },
      size: {
        default: "min-h-14 px-[25px] py-2",
        xs: "min-h-11 px-2 text-sm",
        sm: "min-h-11 px-3",
        lg: "min-h-14 px-7",
        icon: "size-11",
        "icon-xs": "size-11",
        "icon-sm": "size-11",
        "icon-lg": "size-14",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      className={cn(buttonVariants({ variant, size, className }))}
      data-slot="button"
      {...props}
    />
  );
}

export { Button, buttonVariants };
