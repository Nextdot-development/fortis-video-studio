"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FolderOpen, LayoutGrid, LogOut, Palette, Plus } from "lucide-react";
import { useEditCount } from "@/hooks/use-edit-count";
import { cn } from "@/lib/utils";

const GROUPS = [
  {
    label: "Workspace",
    items: [
      { href: "/", label: "Edits", icon: LayoutGrid, count: true },
      { href: "/?new=1", label: "New edit", icon: Plus },
      { href: "/uploads", label: "Uploads", icon: FolderOpen },
    ],
  },
  { label: "Settings", items: [{ href: "/brand", label: "Brand", icon: Palette }] },
];

const isCurrent = (pathname: string | null, href: string, creating: boolean) => {
  if (pathname === null) return false;
  if (href === "/?new=1") return pathname === "/" && creating;
  if (href === "/") return (pathname === "/" && !creating) || pathname.startsWith("/edits/");
  return pathname === href || pathname.startsWith(`${href}/`);
};

/** Without a pathname (while the URL is not known yet) nothing is marked current. */
export function AppSidebar({ pathname, creating = false }: { pathname: string | null; creating?: boolean }) {
  const count = useEditCount(pathname);
  const router = useRouter();
  return (
    <div className="min-w-0 border-b bg-sidebar nav:border-r nav:border-b-0">
    <aside className="no-scrollbar flex items-center gap-3 overflow-x-auto p-3 nav:sticky nav:top-0 nav:h-svh nav:flex-col nav:items-stretch nav:gap-4 nav:overflow-x-visible nav:overflow-y-auto nav:pt-0">
      {/* As tall as the page's top bar and a side sheet's header (56 px), so their lines meet. */}
      <div className="flex shrink-0 items-center nav:-mx-3 nav:h-14 nav:border-b nav:px-3">
        <Link href="/" className="rounded-sm px-2 py-1.5 text-15 font-semibold whitespace-nowrap">
          Video Studio Fortis
        </Link>
      </div>
      <nav aria-label="Main" className="flex gap-1 nav:flex-col nav:gap-4">
        {GROUPS.map((g) => (
          <div key={g.label} className="flex gap-1 nav:flex-col nav:gap-0.5">
            <p className="hidden px-2 pb-1 text-xs font-medium text-muted-foreground nav:block">{g.label}</p>
            {g.items.map(({ href, label, icon: Icon, ...item }) => {
              const current = isCurrent(pathname, href, creating);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-sm px-2 py-[7px] text-sm whitespace-nowrap transition-colors duration-150 hover:bg-accent",
                    current && "bg-secondary-hover font-medium hover:bg-secondary-hover",
                  )}
                >
                  <Icon className="size-4" />
                  {label}
                  {"count" in item && count !== null && (
                    <span className="ml-auto hidden text-xs text-muted-foreground tabular-nums nav:inline">{count}</span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <footer className="mt-auto hidden flex-col border-t pt-3 nav:flex">
        <button
          type="button"
          onClick={async () => {
            await fetch("/api/sign-out", { method: "POST" });
            router.replace("/sign-in");
            router.refresh();
          }}
          className="flex w-full items-center gap-2 rounded-sm px-2 py-[7px] text-sm text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground"
        >
          <LogOut className="size-4" /> Sign out
        </button>
      </footer>
    </aside>
    </div>
  );
}

export function ActiveSidebar() {
  return <AppSidebar pathname={usePathname()} creating={useSearchParams().has("new")} />;
}
