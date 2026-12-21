"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

/**
 * A switch that flips the moment it is clicked while the change saves in the background (which can take a while: the
 * film's timeline is worked out again). Clicks are saved one after another, in order; if a save fails the switch goes
 * back to what is saved and the reason is shown.
 *
 * `saved`: the value the server has. `save`: stores a value, true or the reason it failed.
 */
export function useInstantToggle(saved: boolean, save: (on: boolean) => Promise<true | string>): [boolean, (on: boolean) => void, boolean] {
  // The value clicked, until the server has it (then `saved` shows it again).
  const [shown, setShown] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const last = useRef(0);
  const toggle = useCallback(
    (on: boolean) => {
      setShown(on);
      setBusy(true);
      const n = ++last.current;
      chain.current = chain.current.then(async () => {
        const r = await save(on).catch((e: Error) => e.message || "Could not save the change.");
        // Only the last click decides what is shown once saving is over.
        if (n !== last.current) return;
        setBusy(false);
        if (r !== true) toast.error(r);
        setShown(null);
      });
    },
    [save],
  );
  return [shown ?? saved, toggle, busy];
}
