"use client";

import { useState } from "react";
import { Clapperboard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function SignInForm() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    }).catch(() => null);
    if (res?.ok) {
      const next = new URLSearchParams(window.location.search).get("next");
      window.location.href = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
      return;
    }
    setError(res ? "That password is not right. Check it and try again." : "The studio could not be reached. Try again in a moment.");
    setBusy(false);
  }

  return (
    <div className="w-full max-w-[380px] rounded-lg border bg-card p-6 shadow-sm">
      <span className="flex size-9 items-center justify-center rounded-sm bg-primary text-primary-foreground">
        <Clapperboard className="size-4" />
      </span>
      <h1 className="mt-4 text-xl font-semibold tracking-[-0.01em]">Sign in to Video Studio Fortis</h1>
      <p className="mt-1 text-sm text-muted-foreground">Enter the studio password to continue.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <Field label="Password" htmlFor="password" error={error}>
          <Input
            id="password"
            type="password"
            autoFocus
            autoComplete="current-password"
            aria-invalid={!!error}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button type="submit" className="w-full" disabled={!password || busy}>
          {busy && <Loader2 className="animate-spin" />} Sign in
        </Button>
      </form>
    </div>
  );
}
