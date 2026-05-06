import { useEffect, useState, type RefObject } from "react";

export function useSidebarWidthCompact(
  ref: RefObject<HTMLElement | null>,
  threshold: number
) {
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const syncCompact = (width: number) => {
      const nextCompact = width <= threshold;
      setCompact((previous) => (previous === nextCompact ? previous : nextCompact));
    };

    syncCompact(element.clientWidth);

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? element.clientWidth;
      syncCompact(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, threshold]);

  return compact;
}
