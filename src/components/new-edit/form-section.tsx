import type { ReactNode } from "react";

type Props = { label: string; optional?: boolean; description?: ReactNode; action?: ReactNode; children: ReactNode };

/** One numbered part of the New edit sheet: a 13 px label, an optional muted line, then its fields. */
export function FormSection({ label, optional, description, action, children }: Props) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-13 font-medium">
            {label}
            {optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
          </h3>
          {description && <p className="mt-0.5 text-13 text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** "──── or paste a Google Docs or Sheets link ────" */
export function OrDivider({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-13 text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
