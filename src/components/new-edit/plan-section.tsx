"use client";

import { useState } from "react";
import { FileText, Link2, Loader2 } from "lucide-react";
import { FileDrop } from "@/components/new-edit/file-drop";
import { FormSection, OrDivider } from "@/components/new-edit/form-section";
import { PlanSummary } from "@/components/new-edit/plan-summary";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { usePlanReader } from "@/hooks/use-plan-reader";

export function PlanSection({ reader }: { reader: ReturnType<typeof usePlanReader> }) {
  const [url, setUrl] = useState("");
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");

  return (
    <FormSection label="2. Planning document">
      {reader.plan ? (
        <div className="flex items-center gap-3 rounded-sm border p-2 pl-3">
          <FileText className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm">{reader.source}</span>
          <Button type="button" variant="outline" size="sm" onClick={reader.clear}>
            Use another document
          </Button>
        </div>
      ) : (
        <>
          <FileDrop accept=".pdf,.docx,.txt" label="Drop the planning document, or click to browse" hint="PDF, Word (.docx) or text" onFiles={([file]) => reader.read({ file })} />
          <OrDivider>or paste a Google Docs link</OrDivider>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void reader.read({ url });
            }}
          >
            <div className="relative min-w-0 flex-1">
              <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/document/d/…" aria-label="Google Docs link" className="pl-9" />
            </div>
            <Button type="submit" variant="outline" disabled={!url.trim() || reader.loading}>
              Load
            </Button>
          </form>
          {pasting ? (
            <div className="space-y-3">
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={6}
                autoFocus
                aria-label="Planning document text"
                placeholder={"0:01-0:05\tWho Can Donate A Liver?\tSlide 1\n0:06-0:12\tCut This part\n…"}
                className="font-mono text-13"
              />
              <Button type="button" variant="outline" size="sm" disabled={!text.trim() || reader.loading} onClick={() => reader.read({ text })}>
                Read text
              </Button>
            </div>
          ) : (
            <Button type="button" variant="link" className="self-start text-13 text-muted-foreground hover:text-foreground" onClick={() => setPasting(true)}>
              or paste the text
            </Button>
          )}
        </>
      )}
      {reader.loading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Reading the document…
        </p>
      )}
      {reader.error && (
        <Alert variant="error" title="The document could not be read">
          {reader.error}
        </Alert>
      )}
      {reader.plan && <PlanSummary plan={reader.plan} />}
    </FormSection>
  );
}
