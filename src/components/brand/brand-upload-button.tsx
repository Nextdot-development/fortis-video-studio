"use client";

import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { uploadFile } from "@/lib/client/upload";

type Props = {
  label: string;
  accept: string;
  kind: "logo" | "endShort" | "endLong" | "font";
  hospital?: string;
  /** Asked before a file replaces the one in use, e.g. "The Kalyan logo is replaced in every film rendered from now on." */
  replaces?: string;
  onDone: () => void;
};

/** Uploads a brand file and files it in the brand folder. */
export function BrandUploadButton({ label, accept, kind, hospital, replaces, onDone }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [pending, setPending] = useState<File | null>(null);

  async function send(file: File) {
    setProgress(0);
    try {
      const up = await uploadFile(file, setProgress, undefined, kind === "font" ? "font" : kind === "logo" ? "logo" : "end-screen");
      const res = await fetch("/api/brand/assets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, hospital, upload: up.upload, name: file.name }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      toast.success(kind === "font" ? `Added the font ${body.font}.` : `Replaced with ${file.name}.`);
      onDone();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setProgress(null);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" disabled={progress !== null} onClick={() => input.current?.click()}>
        {progress !== null ? <Loader2 className="animate-spin" /> : <Upload />}
        {progress !== null ? <span className="tabular-nums">{Math.round(progress * 100)}%</span> : label}
      </Button>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            if (replaces) setPending(f);
            else void send(f);
          }
          e.target.value = "";
        }}
      />
      {replaces && (
        <ConfirmDialog
          open={!!pending}
          title={`Use ${pending?.name ?? "this file"}?`}
          description={replaces}
          confirmLabel="Replace"
          destructive={false}
          onClose={() => setPending(null)}
          onConfirm={() => (pending ? send(pending) : undefined)}
        />
      )}
    </>
  );
}
