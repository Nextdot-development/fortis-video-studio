import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export type Crumb = { label: string; href?: string };

/** Breadcrumbs on the left (the last one is the current page), actions on the right. */
export function TopBar({ crumbs: own, actions }: { crumbs: Crumb[]; actions?: ReactNode }) {
  const crumbs: Crumb[] = [{ label: "Video Studio Fortis", href: "/" }, ...own];
  return (
    <header className="top-0 z-30 flex h-14 shrink-0 items-center gap-4 border-b bg-[rgba(255,255,255,0.85)] px-4 backdrop-blur-[8px] nav:sticky nav:px-6">
      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <Fragment key={i}>
                {i > 0 && <ChevronRight className="size-3.5 shrink-0" aria-hidden />}
                <li className={last ? "min-w-0 truncate font-medium text-foreground" : "shrink-0"} aria-current={last ? "page" : undefined}>
                  {c.href && !last ? (
                    <Link href={c.href} className="transition-colors duration-150 hover:text-foreground">
                      {c.label}
                    </Link>
                  ) : (
                    c.label
                  )}
                </li>
              </Fragment>
            );
          })}
        </ol>
      </nav>
      {/* On narrow screens the page shows these under its title instead (see Page). */}
      {actions && <div className="hidden shrink-0 items-center gap-2 nav:flex">{actions}</div>}
    </header>
  );
}
