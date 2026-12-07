import { Suspense } from "react";
import { ActiveSidebar, AppSidebar } from "@/components/shell/app-sidebar";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-svh grid-cols-1 nav:grid-cols-[240px_minmax(0,1fr)]">
      <Suspense fallback={<AppSidebar pathname={null} />}>
        <ActiveSidebar />
      </Suspense>
      <div className="flex min-w-0 flex-col">{children}</div>
    </div>
  );
}
