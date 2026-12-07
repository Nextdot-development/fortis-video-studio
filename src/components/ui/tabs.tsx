"use client";

import * as React from "react";
import { Tabs as TabsPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn("flex flex-col gap-4", className)} {...props} />;
}

/** Segmented control: grey track, the selected tab is a white chip. */
export const tabListClass = "inline-flex w-fit max-w-full flex-wrap items-center gap-0.5 rounded-sm bg-muted p-[3px]";
export const tabClass =
  "inline-flex h-[30px] shrink-0 items-center justify-center gap-1.5 rounded-xs px-3 text-13 font-medium whitespace-nowrap text-muted-foreground transition-colors duration-150 hover:text-foreground disabled:pointer-events-none disabled:opacity-50 aria-selected:bg-card aria-selected:text-foreground aria-selected:shadow-sm [&_svg]:size-3.5";

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List data-slot="tabs-list" className={cn(tabListClass, className)} {...props} />;
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return <TabsPrimitive.Trigger data-slot="tabs-trigger" className={cn(tabClass, className)} {...props} />;
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" className={cn("outline-none", className)} {...props} />;
}

/** Count shown after a tab label. */
function TabCount({ children }: { children: React.ReactNode }) {
  return <span className="text-xs text-muted-foreground tabular-nums">{children}</span>;
}

export { Tabs, TabsList, TabsTrigger, TabsContent, TabCount };
