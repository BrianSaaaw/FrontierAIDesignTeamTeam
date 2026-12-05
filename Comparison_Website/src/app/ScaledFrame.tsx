"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Renders a site at a real device width (1440 desktop / 390 mobile) and scales it
 * down to fit its pane, so both sides are judged at the layout they were built for.
 * sandbox="allow-scripts" (no allow-same-origin): the site runs, but can't touch the arena.
 */
export default function ScaledFrame({
  src, deviceWidth, title, onLoad, hidden,
}: { src: string; deviceWidth: number; title: string; onLoad?: () => void; hidden?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const scale = size.w ? Math.min(1, size.w / deviceWidth) : 1;
  const width = Math.min(deviceWidth, size.w / scale || deviceWidth);
  return (
    <div ref={box} className={`absolute inset-0 overflow-hidden ${hidden ? "invisible" : ""}`} aria-hidden={hidden}>
      <iframe
        src={src}
        title={title}
        onLoad={onLoad}
        sandbox="allow-scripts allow-forms allow-popups"
        referrerPolicy="no-referrer"
        className="border-0 bg-white origin-top-left absolute top-0"
        style={{
          width,
          height: size.h / scale,
          transform: `scale(${scale})`,
          left: Math.max(0, (size.w - width * scale) / 2),
        }}
      />
    </div>
  );
}
