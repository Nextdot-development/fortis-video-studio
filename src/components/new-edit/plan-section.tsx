"use client";

import { useState } from "react";
import { ClipboardPaste, FileText, Link2, Loader2, Upload } from "lucide-react";
import { FileDrop } from "@/components/new-edit/file-drop";
import { FormSection } from "@/components/new-edit/form-section";
import { PlanSummary } from "@/components/new-edit/plan-summary";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { ReactNode } from "react";
import type { usePlanReader } from "@/hooks/use-plan-reader";

/** `summary`: shown instead of the table of what was read (Guard of Honour's document is plain text). */
export function PlanSection({ reader, optional, description, label = "2. Planning document", summary }: { reader: ReturnType<typeof usePlanReader>; optional?: boolean; description?: string; label?: string; summary?: ReactNode }) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");

  return (
    <FormSection label={label} optional={optional} description={description}>
      {reader.plan ? (
        <div className="flex items-center gap-3 rounded-sm border p-2 pl-3">
          <FileText className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm">{reader.source}</span>
          <Button type="button" variant="outline" size="sm" onClick={reader.clear}>
            Use another document
          </Button>
        </div>
      ) : (
        // The three ways to give it, side by side as for the recording ("or paste the text" was hard to find).
        <Tabs defaultValue="upload" className="gap-3">
          <TabsList>
            <TabsTrigger value="upload">
              <Upload /> Upload
            </TabsTrigger>
            <TabsTrigger value="link">
              <Link2 /> Google link
            </TabsTrigger>
            <TabsTrigger value="text">
              <ClipboardPaste /> Paste text
            </TabsTrigger>
          </TabsList>
          <TabsContent value="upload">
            <FileDrop accept=".pdf,.docx,.xlsx,.txt" label="Drop the planning document, or click to browse" hint="PDF, Word (.docx), Excel (.xlsx) or text" onFiles={([file]) => reader.read({ file })} />
          </TabsContent>
          <TabsContent value="link">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void reader.read({ url });
              }}
            >
              <div className="relative min-w-0 flex-1">
                <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/…" aria-label="Google Docs or Sheets link" className="pl-9" />
              </div>
              <Button type="submit" variant="outline" disabled={!url.trim() || reader.loading}>
                Load
              </Button>
            </form>
          </TabsContent>
          <TabsContent value="text" className="space-y-3">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={8}
              aria-label="Planning document text"
              placeholder={summary !== undefined ? "Paste the tribute here" : "0:01-0:05\tWho Can Donate A Liver?\tSlide 1\n0:06-0:12\tCut This part\n…"}
              className="font-mono text-13"
            />
            <Button type="button" variant="outline" disabled={!text.trim() || reader.loading} onClick={() => reader.read({ text })}>
              Read text
            </Button>
          </TabsContent>
        </Tabs>
      )}
      {reader.loading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Reading the document…
        </p>
      )}
      {reader.pending && (
        <Alert title="No internet: the document will be read later">
          The link is kept. Create the edit now: the document is read by itself once the computer is back online. Add its b-roll in the edit&apos;s B-roll tab then.
        </Alert>
      )}
      {reader.error && (
        <Alert variant="error" title="The document could not be read">
          {reader.error}
        </Alert>
      )}
      {reader.plan && (summary !== undefined ? summary : <PlanSummary plan={reader.plan} />)}
    </FormSection>
  );
}
