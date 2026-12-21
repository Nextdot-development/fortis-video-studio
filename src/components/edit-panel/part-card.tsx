"use client";

import { useCallback, useState } from "react";
import { useInstantToggle } from "@/hooks/use-instant-toggle";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { FullEdit } from "@/hooks/use-edit";
import type { Edit } from "@/lib/edits";

/**
 * Testimonial told by the doctor: whether the film ends on "Stay tuned for Part n" before the end screen (a case told
 * over several films), and which part it announces.
 */
export function PartCard({ edit, save }: { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> }) {
  const saved = (edit.settings as { part?: unknown } | null)?.part;
  const current = typeof saved === "number" ? saved : null;
  const [part, setPart] = useState(String(current ?? 2));
  const [busy, setBusy] = useState(false);
  const locked = edit.status === "rendering" || edit.status === "preparing";

  const store = async (value: number | null) => {
    setBusy(true);
    const r = await save({ settings: { part: value } });
    setBusy(false);
    if (r !== true) toast.error(r);
  };
  // Flips at once; saved in the background.
  const [on, setOn] = useInstantToggle(
    current !== null,
    useCallback((v: boolean) => save({ settings: { part: v ? Math.max(2, Number(part) || 2) : null } }), [save, part]),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>“Stay tuned” card</CardTitle>
        <CardDescription>For a case told over several films: the film ends on “Stay tuned for Part {part || "2"}” (3.9 s) before the end screen.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
        <div className="flex items-center gap-2">
          <Switch id="part-card" checked={on} disabled={locked} onCheckedChange={setOn} />
          <Label htmlFor="part-card">Show the card</Label>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="part-number" className="text-muted-foreground">
            Part
          </Label>
          <Input
            id="part-number"
            inputMode="numeric"
            className="w-16 tabular-nums"
            value={part}
            disabled={busy || locked}
            onChange={(e) => setPart(e.target.value.replace(/\D/g, "").slice(0, 2))}
            onBlur={() => {
              const n = Math.min(20, Math.max(2, Number(part) || 2));
              setPart(String(n));
              if (current !== null && n !== current) void store(n);
            }}
          />
        </div>
      </CardContent>
    </Card>
  );
}
