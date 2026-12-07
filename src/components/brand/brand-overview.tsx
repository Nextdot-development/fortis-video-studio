"use client";

import { useCallback, useEffect, useState } from "react";
import { Music } from "lucide-react";
import { BrandUploadButton } from "@/components/brand/brand-upload-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { BrandInfo } from "@/lib/brand/info";

const file = (rel: string) => `/api/brand/file?path=${encodeURIComponent(rel)}`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function BrandOverview() {
  const [info, setInfo] = useState<BrandInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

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
  const bust = `&v=${version}`;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Hospitals</CardTitle>
          <CardDescription>Replacements apply to the next render.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 @c3:grid-cols-2">
          {info.hospitals.map((h) => (
            <div key={h.id} className="space-y-4 rounded-sm border p-4">
              <p className="font-medium">{h.name}</p>
              <div className="flex flex-wrap items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {h.logo && <img src={file(h.logo) + bust} alt={`${h.name} logo`} className="h-12 max-w-48 rounded-xs border bg-card object-contain p-1" />}
                <BrandUploadButton label="Replace logo" accept="image/*" kind="logo" hospital={h.id} replaces={`It replaces the ${h.name} logo in every film rendered from now on.`} onDone={load} />
              </div>
              <div className="flex flex-wrap gap-4">
                {[
                  { src: h.endShort, kind: "endShort" as const, label: "Short end screen" },
                  { src: h.endLong, kind: "endLong" as const, label: "Long end screen" },
                ].map((e) =>
                  e.src ? (
                    <div key={e.kind} className="space-y-2">
                      <video src={file(e.src) + bust} className="h-40 rounded-xs border bg-black" muted controls preload="metadata" aria-label={`${h.name} ${e.label}`} />
                      <BrandUploadButton
                        label={`Replace ${e.label.toLowerCase()}`}
                        accept="video/*"
                        kind={e.kind}
                        hospital={h.id}
                        replaces={`It replaces the ${e.label.toLowerCase()} of ${h.name} in every film rendered from now on.`}
                        onDone={load}
                      />
                    </div>
                  ) : null,
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Fonts</CardTitle>
          <CardAction>
            <BrandUploadButton label="Add a font" accept=".ttf,.otf" kind="font" onDone={load} />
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
                  <TableCell>
                    {f.standIn ? <Badge tone="warn">Stand-in: {f.used ?? "missing"}</Badge> : <Badge tone="ok">{f.used}</Badge>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      <div className="grid gap-6 @c3:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Name plate and title card</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-start gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {info.plateHexagon && <img src={file(info.plateHexagon.file)} alt="Name plate hexagon" className="h-28 rounded-xs border bg-muted p-2" />}
            {info.titleTemplate && <video src={file(info.titleTemplate.video)} className="h-28 rounded-xs border" muted autoPlay loop playsInline aria-label="Title card template" />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Colours</CardTitle>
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
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Music</CardTitle>
          <CardAction>
            <Badge>{info.music.length} tracks</Badge>
          </CardAction>
        </CardHeader>
        {info.music.length ? (
          <ul className="mt-5 border-t">
            {info.music.map((m) => (
              <li key={m.file} className="flex flex-wrap items-center gap-3 border-b px-6 py-3 text-sm last:border-b-0">
                <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
                <span className="text-13 text-muted-foreground tabular-nums">{mmss(m.duration)}</span>
                <audio src={file(m.file)} controls preload="none" className="h-8 w-64 max-w-full" aria-label={`Play ${m.name}`} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Music} title="No music yet" description="Put tracks in the Fortis Background Music folder and run the brand import again." />
        )}
      </Card>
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
