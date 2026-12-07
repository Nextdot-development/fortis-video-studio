import type { ComponentType, ReactNode } from "react";

type Props = { icon: ComponentType<{ className?: string }>; title: string; description: string; action?: ReactNode };

export function EmptyState({ icon: Icon, title, description, action }: Props) {
  return (
    <div className="flex flex-col items-center p-12 text-center">
      <div className="flex size-11 items-center justify-center rounded-full bg-muted">
        <Icon className="size-4 text-muted-foreground" />
      </div>
      <p className="mt-4 text-base font-semibold tracking-[-0.01em]">{title}</p>
      <p className="mt-1 max-w-[380px] text-sm text-muted-foreground">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
