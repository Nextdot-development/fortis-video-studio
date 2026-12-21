"use client";

import { useMemo, useState } from "react";
import { FileDown, Loader2, Pencil, Plus, Search, Stethoscope, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDoctors } from "@/hooks/use-doctors";
import type { Doctor } from "@/lib/brand/doctor-match";
import { HOSPITALS, hospitalShortName } from "@/lib/brand/hospitals";
import { useHospitals } from "@/hooks/use-hospitals";

type Draft = { name: string; designation: string; regNo: string; hospital: string; organisation: string };
const blank: Draft = { name: "", designation: "", regNo: "", hospital: "", organisation: "" };
const draftOf = (d: Doctor): Draft => ({ name: d.name, designation: d.designation, regNo: d.regNo ?? "", hospital: d.hospital ?? "", organisation: d.organisation ?? "" });
const bodyOf = (d: Draft) => ({ name: d.name, designation: d.designation, regNo: d.regNo || null, hospital: d.hospital || null, organisation: d.organisation || null });
const ALL = "all";

/** Brand page: the doctors the name plate is filled from. Add, change or take out a doctor. */
export function DoctorsCard() {
  // Hospitals the Brand page added or renamed show here too.
  useHospitals();
  const { doctors, error, change } = useDoctors();
  const [query, setQuery] = useState("");
  const [hospital, setHospital] = useState(ALL);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Doctor | null>(null);
  const [importing, setImporting] = useState(false);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (doctors ?? []).filter(
      (d) => (hospital === ALL || d.hospital === hospital) && (!q || `${d.name} ${d.designation} ${d.regNo ?? ""}`.toLowerCase().includes(q)),
    );
  }, [doctors, query, hospital]);

  const fromPdf = async () => {
    setImporting(true);
    const before = doctors?.length ?? 0;
    const r = await change("/api/brand/doctors?from=pdf", "POST");
    setImporting(false);
    if (r !== true) return toast.error(r);
    toast.success("Doctors from Fortis Doctors.pdf that were missing are added.");
    void before;
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Doctors</CardTitle>
        <CardDescription>Picked from on New edit and in the name plate: their name, designation and hospital fill in together.</CardDescription>
        <CardAction className="flex items-center gap-2">
          {doctors && <Badge>{doctors.length} doctors</Badge>}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, designation or registration no." aria-label="Search doctors" className="pl-9" />
          </div>
          <Select value={hospital} onValueChange={setHospital}>
            <SelectTrigger aria-label="Hospital" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All hospitals</SelectItem>
              {HOSPITALS.map((h) => (
                <SelectItem key={h.id} value={h.id}>
                  {h.short}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={() => (setAdding(true), setEditing(null))} disabled={adding}>
            <Plus /> Add doctor
          </Button>
          <Button variant="ghost" onClick={() => void fromPdf()} disabled={importing} title="Adds the doctors in fortis_assests/Fortis Doctors.pdf that are not in the list">
            {importing ? <Loader2 className="animate-spin" /> : <FileDown />} Add from Fortis Doctors.pdf
          </Button>
        </div>

        {adding && (
          <DoctorForm
            initial={{ ...blank, hospital: hospital === ALL ? "" : hospital }}
            submitLabel="Add doctor"
            onCancel={() => setAdding(false)}
            onSubmit={async (d) => {
              const r = await change("/api/brand/doctors", "POST", bodyOf(d));
              if (r !== true) return toast.error(r), false;
              toast.success(`Added ${d.name}.`);
              setAdding(false);
              return true;
            }}
          />
        )}

        {error ? (
          <p className="text-sm text-destructive-hover">{error}</p>
        ) : !doctors ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading the doctors…
          </p>
        ) : !doctors.length ? (
          <EmptyState icon={Stethoscope} title="No doctors yet" description="Add a doctor, or add the doctors from fortis_assests/Fortis Doctors.pdf." />
        ) : (
          <div className="max-h-[32rem] overflow-y-auto rounded-sm border">
            <ul>
              {shown.map((d) =>
                editing === d.id ? (
                  <li key={d.id} className="border-b p-3 last:border-b-0">
                    <DoctorForm
                      initial={draftOf(d)}
                      submitLabel="Save"
                      onCancel={() => setEditing(null)}
                      onSubmit={async (x) => {
                        const r = await change(`/api/brand/doctors/${d.id}`, "PATCH", bodyOf(x));
                        if (r !== true) return toast.error(r), false;
                        toast.success(`Saved ${x.name}.`);
                        setEditing(null);
                        return true;
                      }}
                    />
                  </li>
                ) : (
                  <li key={d.id} className="group flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2.5 text-sm last:border-b-0">
                    <span className="min-w-40 font-medium">{d.name}</span>
                    <span className="min-w-0 flex-1 text-muted-foreground">{d.designation || "No designation"}</span>
                    <span className="text-13 text-muted-foreground tabular-nums">{d.regNo ? `Reg. No. ${d.regNo}` : "No reg. no."}</span>
                    <span className="text-13 text-muted-foreground">{d.organisation ?? (d.hospital ? hospitalShortName(d.hospital) : "No hospital")}</span>
                    <span className="flex gap-1">
                      <Button size="icon-sm" variant="ghost" aria-label={`Change ${d.name}`} onClick={() => (setEditing(d.id), setAdding(false))}>
                        <Pencil />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Take out ${d.name}`} onClick={() => setRemoving(d)}>
                        <Trash2 />
                      </Button>
                    </span>
                  </li>
                ),
              )}
              {!shown.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No doctor matches.</li>}
            </ul>
          </div>
        )}
        <ConfirmDialog
          open={!!removing}
          title={`Take ${removing?.name ?? "this doctor"} out of the list?`}
          description="Edits already made keep their name plate; the doctor is no longer offered for new ones."
          confirmLabel="Take out"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            if (!removing) return;
            const r = await change(`/api/brand/doctors/${removing.id}`, "DELETE");
            if (r !== true) toast.error(r);
            else toast.success(`Took out ${removing.name}.`);
          }}
        />
      </CardContent>
    </Card>
  );
}

/** A doctor's name, designation, registration number, hospital and (when not the hospital's usual name) the hospital line. */
function DoctorForm({ initial, submitLabel, onSubmit, onCancel }: { initial: Draft; submitLabel: string; onSubmit: (d: Draft) => Promise<boolean>; onCancel: () => void }) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!d.name.trim()) return toast.error("Give the doctor's name.");
    setBusy(true);
    await onSubmit(d);
    setBusy(false);
  };
  return (
    <form
      className="grid gap-2 rounded-sm border bg-muted/40 p-3 @c2:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Dr Vivek Mahajan" aria-label="Name" autoFocus />
      <Input value={d.designation} onChange={(e) => setD({ ...d, designation: e.target.value })} placeholder="Director - Cardiology" aria-label="Designation" />
      <Input value={d.regNo} onChange={(e) => setD({ ...d, regNo: e.target.value })} placeholder="Registration number" aria-label="Registration number" />
      <Select value={d.hospital} onValueChange={(v) => setD({ ...d, hospital: v })}>
        <SelectTrigger aria-label="Hospital">
          <SelectValue placeholder="Choose the hospital" />
        </SelectTrigger>
        <SelectContent>
          {HOSPITALS.map((h) => (
            <SelectItem key={h.id} value={h.id}>
              {h.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input value={d.organisation} onChange={(e) => setD({ ...d, organisation: e.target.value })} placeholder="Hospital line, if not the usual name" aria-label="Hospital line" />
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
