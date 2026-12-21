"use client";

import { useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { BrandSlot } from "@/components/brand/brand-slot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { loadHospitals } from "@/hooks/use-hospitals";
import type { Hospital } from "@/lib/brand/hospitals";
import type { Slot } from "@/lib/brand/manage";

type Draft = { name: string; short: string; aliases: string; logoOnEndScreen: boolean };
const draftOf = (h?: Hospital): Draft => ({ name: h?.name ?? "", short: h?.short ?? "", aliases: h?.aliases.join(", ") ?? "", logoOnEndScreen: h?.logoOnEndScreen ?? false });

async function send(url: string, method: string, body?: unknown): Promise<true | string> {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const b = await res.json().catch(() => ({}));
  return res.ok ? true : (b.error ?? "That did not work.");
}

/** Brand page: the hospitals films are made for, each with its logo, end screens and testimonial end cards. */
export function HospitalsCard({ hospitals, slots, use, version, onChanged }: { hospitals: Hospital[]; slots: Slot[]; use: Record<string, number>; version: number; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Hospital | null>(null);
  const changed = () => {
    onChanged();
    void loadHospitals(true);
  };
  const slot = (h: Hospital, part: string) => slots.find((s) => s.id === `hospital:${h.id}:${part}`);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hospitals</CardTitle>
        <CardDescription>Each hospital&apos;s logo and end screens. Changes apply to the next render.</CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => (setAdding(true), setEditing(null))} disabled={adding}>
            <Plus /> Add hospital
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {adding && (
          <HospitalForm
            initial={draftOf()}
            submitLabel="Add hospital"
            onCancel={() => setAdding(false)}
            onSubmit={async (d) => {
              const r = await send("/api/brand/hospitals", "POST", d);
              if (r !== true) return toast.error(r), false;
              toast.success(`Added ${d.name}. Now add its logo and end screens.`);
              setAdding(false);
              changed();
              return true;
            }}
          />
        )}
        <div className="grid gap-4 @c3:grid-cols-2">
          {hospitals.map((h) => {
            const missing = ["logo", "endShort", "endLong"].filter((p) => !slot(h, p)?.file).length;
            return (
              <div key={h.id} className="flex min-w-0 flex-col gap-4 rounded-sm border p-4">
                {editing === h.id ? (
                  <HospitalForm
                    initial={draftOf(h)}
                    submitLabel="Save"
                    onCancel={() => setEditing(null)}
                    onSubmit={async (d) => {
                      const r = await send(`/api/brand/hospitals/${h.id}`, "PATCH", d);
                      if (r !== true) return toast.error(r), false;
                      toast.success(`Saved ${d.name}.`);
                      setEditing(null);
                      changed();
                      return true;
                    }}
                  />
                ) : (
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{h.name}</p>
                      <p className="text-13 text-muted-foreground">
                        {h.short} · found in planning documents by “{h.aliases.join("”, “")}” · {use[h.id] ?? 0} {(use[h.id] ?? 0) === 1 ? "edit" : "edits"}
                      </p>
                      {missing > 0 && (
                        <Badge tone="bad" className="mt-2">
                          Films for {h.short} cannot be made until its logo and end screens are added
                        </Badge>
                      )}
                    </div>
                    <Button size="icon-sm" variant="ghost" aria-label={`Change ${h.name}`} onClick={() => (setEditing(h.id), setAdding(false))}>
                      <Pencil />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Delete ${h.name}`} onClick={() => setRemoving(h)}>
                      <Trash2 />
                    </Button>
                  </div>
                )}
                {(["logo", "endShort", "endLong", "testimonialShort", "testimonialLong"] as const).map((p) => {
                  const s = slot(h, p);
                  return s ? <BrandSlot key={s.id} slot={s} version={version} onChanged={onChanged} compact /> : null;
                })}
              </div>
            );
          })}
        </div>
      </CardContent>
      <ConfirmDialog
        open={!!removing}
        title={`Delete ${removing?.name ?? "this hospital"}?`}
        description={
          removing && use[removing.id]
            ? `${use[removing.id]} ${use[removing.id] === 1 ? "edit uses" : "edits use"} it, so it cannot be deleted: choose another hospital for ${use[removing.id] === 1 ? "that edit" : "those edits"} first.`
            : "It goes from every hospital list, and its logo, end screens and testimonial end cards are deleted from the brand files."
        }
        confirmLabel="Delete"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const r = await send(`/api/brand/hospitals/${removing.id}`, "DELETE");
          if (r !== true) return void toast.error(r);
          toast.success(`Deleted ${removing.name}.`);
          changed();
        }}
      />
    </Card>
  );
}

/** A hospital's full name (on films' name plates), short name, the words that find it, and the end-screen logo. */
function HospitalForm({ initial, submitLabel, onSubmit, onCancel }: { initial: Draft; submitLabel: string; onSubmit: (d: Draft) => Promise<boolean>; onCancel: () => void }) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="grid gap-3 rounded-sm border bg-muted/40 p-3 @c2:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!d.name.trim()) return void toast.error("Give the hospital's full name.");
        setBusy(true);
        await onSubmit(d);
        setBusy(false);
      }}
    >
      <Field label="Full name" htmlFor="h-name" className="@c2:col-span-2">
        <Input id="h-name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Fortis Hospital, Kalyan" autoFocus />
      </Field>
      <Field label="Short name" htmlFor="h-short" hint="In lists, e.g. Kalyan.">
        <Input id="h-short" value={d.short} onChange={(e) => setD({ ...d, short: e.target.value })} placeholder="Kalyan" />
      </Field>
      <Field label="Found by" htmlFor="h-aliases" hint="Words that name it in a planning document, separated by commas." optional>
        <Input id="h-aliases" value={d.aliases} onChange={(e) => setD({ ...d, aliases: e.target.value })} placeholder="kalyan" />
      </Field>
      <label className="flex items-center gap-2 text-sm @c2:col-span-2">
        <Switch checked={d.logoOnEndScreen} onCheckedChange={(v) => setD({ ...d, logoOnEndScreen: v })} />
        Keep the corner logo over the end screen (its end screen files do not show the logo)
      </label>
      <div className="flex gap-2 @c2:col-span-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} {submitLabel}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
