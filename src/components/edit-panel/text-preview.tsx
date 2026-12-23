"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** The panel drawn as in the film; waits until typing pauses before asking for a new picture. */
export function TextPreview({
  src,
  vertical,
}: {
  src: string;
  vertical: boolean;
}) {
  const [shown, setShown] = useState(src);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => {
      setShown(src);
      setLoading(true);
    }, 350);
    return () => clearTimeout(t);
  }, [src]);
  return (
    <figure className="w-full">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={shown}
        alt="How this text looks in the film"
        onLoad={() => setLoading(false)}
        className={cn(
          "rounded-sm bg-muted transition-opacity duration-150",
          vertical ? "aspect-[9/16] w-full" : "aspect-video w-full",
          loading && "opacity-60",
        )}
      />
    </figure>
  );
}
