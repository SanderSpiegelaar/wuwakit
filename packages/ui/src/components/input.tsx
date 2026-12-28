import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";
import type * as React from "react";

export const inputStyle =
  "border-input bg-background placeholder:text-muted-foreground aria-invalid:border-destructive h-14 w-full min-w-0 rounded-lg border-[1.5px] px-[18px] font-normal disabled:opacity-50";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      className={cn(inputStyle, className)}
      data-slot="input"
      type={type}
      {...props}
    />
  );
}

export { Input };
