"use client";

import { useEffect, useState } from "react";
import { CloudDownload, ExternalLink, Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

type Props = { link: string; onImport: () => void };

/** Offers the raw recording linked in the planning document; Import starts downloading it straight away. */
export function RawLinkBanner({ link, onImport }: Props) {
  const google = /(^|\.)google\.com\//.test(link.replace(/^https?:\/\//, ""));
  const [files, setFiles] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!google) return;
    let live = true;
    fetch("/api/drive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: link }) })
      .then(async (r) => {
        const body = await r.json();
        if (!live) return;
        if (r.ok) setFiles(body.files);
        else setError(body.error);
      })
      .catch(() => live && setError("The link could not be checked. Try again, or upload the file instead."));
    return () => {
      live = false;
    };
  }, [link, google]);

  const folder = /\/folders\//.test(link);
  const names = files?.map((f) => f.name).filter(Boolean) ?? [];
  const detail = !google
    ? "This link is not Google Drive, so it can’t be imported automatically. Open it and upload the file below."
    : error
      ? error
      : files === null
        ? "Checking the link…"
        : `${folder ? "Drive folder" : "Drive file"}${names.length ? ` · ${names.join(", ")}` : ""}`;

  return (
    <Alert
      icon={CloudDownload}
      title="Raw recording found in the planning document"
      action={
        google ? (
          <Button variant="outline" size="sm" onClick={onImport} disabled={!!error || files === null}>
            {files === null && !error ? <Loader2 className="animate-spin" /> : <CloudDownload />} Import
          </Button>
        ) : (
          <Button variant="outline" size="sm" asChild>
            <a href={link} target="_blank" rel="noreferrer">
              <ExternalLink /> Open link
            </a>
          </Button>
        )
      }
    >
      <span className="block truncate text-13">{detail}</span>
    </Alert>
  );
}
