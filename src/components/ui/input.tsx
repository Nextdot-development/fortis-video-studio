import * as React from "react";
import { cn } from "@/lib/utils";

/** Shared look of text fields: 36 px, input border, small shadow, soft grey focus ring. */
export const fieldClass =
  "w-full min-w-0 rounded-sm border border-input bg-card text-sm text-foreground shadow-sm transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:shadow-[0_0_0_3px_rgba(161,161,170,0.3)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return <input type={type} data-slot="input" className={cn(fieldClass, "h-9 px-3", className)} {...props} />;
}

export { Input };
