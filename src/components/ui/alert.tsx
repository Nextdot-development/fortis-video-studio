import * as React from "react";
import { AlertTriangle, CircleAlert, Info } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "default" | "error" | "warning";

const STYLES: Record<Variant, string> = {
  default: "border-border bg-card text-foreground",
  error: "border-[rgba(220,38,38,0.4)] bg-[#fef2f2] text-[#b91c1c]",
  warning: "border-[#fcd34d] bg-[#fffbeb] text-foreground",
};

const ICONS: Record<Variant, React.ComponentType<{ className?: string }>> = { default: Info, error: CircleAlert, warning: AlertTriangle };

type Props = Omit<React.ComponentProps<"div">, "title"> & {
  variant?: Variant;
  title?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
};

/** Bordered row: icon, title, text, and an optional action on the right. */
function Alert({ className, variant = "default", title, icon, action, children, ...props }: Props) {
  const Icon = icon ?? ICONS[variant];
  return (
    <div
      data-slot="alert"
      role={variant === "error" ? "alert" : "status"}
      className={cn("flex flex-wrap items-start gap-x-3 gap-y-2 rounded-sm border px-3.5 py-3 text-sm [overflow-wrap:anywhere]", STYLES[variant], className)}
      {...props}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", variant === "warning" && "text-warn")} />
      <div className="min-w-0 flex-1 basis-56">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cn(variant === "default" && title ? "text-muted-foreground" : "", "[&_a]:underline [&_a]:underline-offset-2")}>{children}</div>}
      </div>
      {action && <div className="ml-7 flex shrink-0 items-center gap-2 self-center @c2:ml-0">{action}</div>}
    </div>
  );
}

export { Alert };
