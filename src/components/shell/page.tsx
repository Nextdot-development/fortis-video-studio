import type { ReactNode } from "react";
import { TopBar, type Crumb } from "@/components/shell/top-bar";

type Props = {
  crumbs: Crumb[];
  actions?: ReactNode;
  title: ReactNode;
  /** One sentence saying what the page is for. */
  description?: ReactNode;
  /** Next to the title, e.g. a status badge. */
  aside?: ReactNode;
  children: ReactNode;
};

export function Page({ crumbs, actions, title, description, aside, children }: Props) {
  return (
    <>
      <TopBar crumbs={crumbs} actions={actions} />
      <main className="@container mx-auto flex w-full max-w-[1400px] min-w-0 flex-col gap-6 p-4 nav:p-6">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h1 className="break-words">{title}</h1>
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          </div>
          {aside && <div className="flex shrink-0 items-center gap-2 pt-1">{aside}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 nav:hidden">{actions}</div>}
        {children}
      </main>
    </>
  );
}
