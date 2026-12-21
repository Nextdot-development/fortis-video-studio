"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2, Type } from "lucide-react";
import { BrandSlot, brandFileUrl, deleteBrandFile } from "@/components/brand/brand-slot";
import { BrandUploadButton } from "@/components/brand/brand-upload-button";
import { DoctorsCard } from "@/components/brand/doctors-card";
import { HospitalsCard } from "@/components/brand/hospitals-card";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { BrandInfo } from "@/lib/brand/info";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** Brand page: everything films are made from, each added, replaced or deleted here. */
export function BrandOverview() {
  const [info, setInfo] = useState<BrandInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [removing, setRemoving] = useState<{ query: string; what: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/brand", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setInfo(body);
      setError(null);
    } catch (err) {
      setError((err as Error).message || "The brand files could not be loaded.");
    }
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  if (error)
    return (
      <Alert variant="error" title="Brand files are not set up" action={<Button variant="outline" size="sm" onClick={() => void load()}>Try again</Button>}>
        {error}
      </Alert>
    );
  if (!info) return <BrandSkeleton />;
  const slot = (id: string) => info.slots.find((s) => s.id === id);
  const templates = ["titleVideo", "titleWindow", "plateHexagon", "partBackground", "mythBackground", "mythTitle", "mythMarksTop", "mythMarksBottom"];

  return (
    <>
      <HospitalsCard hospitals={info.hospitals} slots={info.slots} use={info.hospitalUse} version={version} onChanged={() => void load()} />

      <DoctorsCard />

      <Card>
        <CardHeader>
          <CardTitle>Music and sound</CardTitle>
          <CardDescription>The background music, and the tracks BG cut, Myth vs Fact and Guard of Honour have of their own. Plus the transition whoosh.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="grid gap-5 @c3:grid-cols-2">
            {["backgroundMusic", "bgcutMusic", "mythMusic", "guardMusic", "transitionSound"].map((id) => {
              const s = slot(id);
              return s ? <BrandSlot key={id} slot={s} version={version} onChanged={() => void load()} /> : null;
            })}
          </div>
          {info.music.some((m) => !info.musicChoices.some((c) => c.file === m.file)) && (
            <p className="text-sm font-medium">
              Other tracks <span className="font-normal text-muted-foreground">: not used in films</span>
            </p>
          )}
          {info.music.filter((m) => !info.musicChoices.some((c) => c.file === m.file)).length ? (
            <ul className="rounded-sm border">
              {info.music.filter((m) => !info.musicChoices.some((c) => c.file === m.file)).map((m) => (
                <li key={m.file} className="flex flex-wrap items-center gap-3 border-b px-4 py-2.5 text-sm last:border-b-0">
                  <span className="min-w-0 flex-1 truncate font-medium" title={m.name}>
                    {m.name}
                  </span>
                  <span className="text-13 text-muted-foreground tabular-nums">{mmss(m.duration)}</span>
                  <audio src={brandFileUrl(m.file, version)} controls preload="none" className="h-8 w-64 max-w-full" aria-label={`Play ${m.name}`} />
                  <Button size="icon-sm" variant="ghost" aria-label={`Delete ${m.name}`} onClick={() => setRemoving({ query: `music=${encodeURIComponent(m.file)}`, what: m.name })}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Fonts</CardTitle>
          <CardDescription>Each part of a film uses its brand font when it is here, else the stand-in shown. Adding a font with the same name replaces it.</CardDescription>
          <CardAction>
            <BrandUploadButton label="Add a font" accept=".ttf,.otf" target={{ kind: "font" }} onDone={() => void load()} />
          </CardAction>
        </CardHeader>
        <div className="mt-5 border-t">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Used for</TableHead>
                <TableHead>Brand font</TableHead>
                <TableHead>In use</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {info.fonts.map((f) => (
                <TableRow key={f.role}>
                  <TableCell className="font-medium">{f.label}</TableCell>
                  <TableCell className="text-muted-foreground">{f.wanted}</TableCell>
                  <TableCell>{f.standIn ? <Badge tone="warn">Stand-in: {f.used ?? "missing"}</Badge> : <Badge tone="ok">{f.used}</Badge>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <CardContent className="mt-4">
          <p className="mb-2 text-sm font-medium">Fonts added here</p>
          {info.fontFiles.length ? (
            <ul className="rounded-sm border">
              {info.fontFiles.map((f) => (
                <li key={f.file} className="flex items-center gap-3 border-b px-4 py-2 text-sm last:border-b-0">
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="text-13 text-muted-foreground">{f.file.split(".").pop()?.toUpperCase()}</span>
                  <Button size="icon-sm" variant="ghost" aria-label={`Delete ${f.name}`} onClick={() => setRemoving({ query: `font=${encodeURIComponent(f.file)}`, what: f.name })}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Type} title="No fonts added" description="The studio's own fonts are in use. Add a brand font (.ttf or .otf) to use it instead." />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Templates and artwork</CardTitle>
          <CardDescription>The title card, name plate, &ldquo;Part 2&rdquo; card and Myth vs Fact artwork. Films need each of them, so they can be replaced but not deleted.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 @c2:grid-cols-2 @c3:grid-cols-3">
          {templates.map((id) => {
            const s = slot(id);
            return s ? <BrandSlot key={id} slot={s} version={version} onChanged={() => void load()} compact /> : null;
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Colours</CardTitle>
          <CardDescription>Measured from the sample films; set in the templates.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 @c2:grid-cols-2">
          {info.colours.map((c) => (
            <div key={c.name} className="flex items-center gap-2 text-sm">
              <span className="size-6 shrink-0 rounded-xs border" style={{ background: c.value }} />
              <span className="min-w-0 truncate">{c.name}</span>
              <span className="ml-auto font-mono text-xs text-muted-foreground">{c.value}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!removing}
        title={`Delete ${removing?.what ?? "this file"}?`}
        description={removing?.query.startsWith("music") ? "It is deleted from the brand files. Films that chose it get the default track." : "It is deleted from the brand files. Text that used it falls back to the stand-in font."}
        confirmLabel="Delete"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing && (await deleteBrandFile(removing.query, removing.what))) void load();
        }}
      />
    </>
  );
}

function BrandSkeleton() {
  return (
    <>
      {[0, 1].map((i) => (
        <div key={i} className="rounded-lg border bg-card px-6 pt-5 pb-6 shadow-sm">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="mt-2 h-4 w-96 max-w-full" />
          <div className="mt-5 grid gap-4 @c3:grid-cols-2">
            <Skeleton className="h-56" />
            <Skeleton className="h-56" />
          </div>
        </div>
      ))}
    </>
  );
}
