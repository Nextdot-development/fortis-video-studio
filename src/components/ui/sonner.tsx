"use client";

import { CircleCheck, CircleX, Info, Loader2, TriangleAlert } from "lucide-react";
import { Toaster as Sonner } from "sonner";

/** Bottom-right stack of white cards: green/red/grey icon, a plain sentence and a close button. */
export function Toaster() {
  return (
    <Sonner
      theme="light"
      position="bottom-right"
      closeButton
      gap={8}
      style={{ "--width": "360px" } as React.CSSProperties}
      icons={{
        success: <CircleCheck className="size-4 text-ok" />,
        error: <CircleX className="size-4 text-bad" />,
        info: <Info className="size-4 text-muted-foreground" />,
        warning: <TriangleAlert className="size-4 text-muted-foreground" />,
        loading: <Loader2 className="size-4 animate-spin text-muted-foreground" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "relative flex w-full max-w-[360px] items-start gap-3 rounded-lg border bg-card py-3 pr-10 pl-4 text-sm text-foreground shadow-lg",
          icon: "mt-0.5 shrink-0",
          content: "min-w-0 flex-1",
          title: "font-medium",
          description: "text-13 text-muted-foreground",
          closeButton:
            "absolute top-2.5 right-2.5 left-auto flex size-6 items-center justify-center rounded-xs border-0 bg-transparent text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground [&_svg]:size-3.5",
          actionButton: "h-8 rounded-sm bg-primary px-3.5 text-13 font-medium text-primary-foreground",
        },
      }}
    />
  );
}
