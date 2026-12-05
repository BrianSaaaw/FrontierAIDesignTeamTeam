"use client";
import { useEffect, useRef, useState } from "react";
import { MODEL_LOGOS, modelLabel } from "@/lib/config";

/**
 * Company logo for a model (leaderboard only; never rendered on the voting screen).
 * Falls back to a lettermark if the logo file isn't in public/logos yet.
 */
export function ModelLogo({ model, size = 18 }: { model: string; size?: number }) {
  const info = MODEL_LOGOS[model];
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // An image that failed before React hydrated never fires onError; catch that case too.
  useEffect(() => {
    const el = img.current;
    if (el && el.complete && el.naturalWidth === 0) setFailed(true);
  }, []);
  const box = { width: size, height: size };
  if (!info || failed) {
    const mark = info?.mark ?? modelLabel(model).slice(0, 2);
    return (
      <span aria-hidden className="inline-grid place-items-center shrink-0 rounded-full font-semibold"
        style={{ ...box, fontSize: size * 0.42, background: "var(--grid)", color: "var(--ink-2)" }}>
        {mark}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny local SVGs; next/image adds nothing here
    <img ref={img} src={info.src} alt="" aria-hidden width={size} height={size} onError={() => setFailed(true)}
      className="shrink-0 object-contain rounded-full bg-white ring-1 ring-line"
      style={{ ...box, padding: Math.max(1, Math.round(size * 0.1)) }} />
  );
}

/** Logo + model name, for row labels, legends and tables. */
export function ModelName({ model, size = 18, className = "" }: { model: string; size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 min-w-0 ${className}`}>
      <ModelLogo model={model} size={size} />
      <span className="truncate">{modelLabel(model)}</span>
    </span>
  );
}
