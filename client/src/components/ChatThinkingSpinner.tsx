import { useEffect, useMemo, useState } from "react";
import spinnerCatalog, { type BrailleSpinnerName } from "unicode-animations";

type ChatThinkingSpinnerProps = {
  spinnerName?: string | null;
  ariaLabel?: string | null;
  decorative?: boolean;
  className?: string;
};

const DEFAULT_SPINNER_NAME: BrailleSpinnerName = "helix";
const DEFAULT_ARIA_LABEL = "BenchOS is thinking";

function resolveSpinnerName(spinnerName?: string | null): BrailleSpinnerName {
  if (spinnerName && spinnerName in spinnerCatalog) {
    return spinnerName as BrailleSpinnerName;
  }
  return DEFAULT_SPINNER_NAME;
}

export default function ChatThinkingSpinner({
  spinnerName,
  ariaLabel = DEFAULT_ARIA_LABEL,
  decorative = false,
  className
}: ChatThinkingSpinnerProps) {
  const resolvedSpinnerName = useMemo(() => resolveSpinnerName(spinnerName), [spinnerName]);
  const spinner = spinnerCatalog[resolvedSpinnerName];
  const [frameIndex, setFrameIndex] = useState(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setPrefersReducedMotion(mediaQuery.matches);
    updatePreference();
    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", updatePreference);
      return () => mediaQuery.removeEventListener("change", updatePreference);
    }
    mediaQuery.addListener(updatePreference);
    return () => mediaQuery.removeListener(updatePreference);
  }, []);

  useEffect(() => {
    setFrameIndex(0);
    if (prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setFrameIndex((currentFrame) => (currentFrame + 1) % spinner.frames.length);
    }, spinner.interval);
    return () => window.clearInterval(timer);
  }, [prefersReducedMotion, spinner.frames.length, spinner.interval]);

  return (
    <span
      className={`chat-thinking-spinner${className ? ` ${className}` : ""}`}
      role={decorative ? undefined : "status"}
      aria-live={decorative ? undefined : "polite"}
      aria-hidden={decorative ? "true" : undefined}
    >
      <span className="chat-thinking-frame" aria-hidden="true">
        {spinner.frames[frameIndex] ?? spinner.frames[0] ?? "…"}
      </span>
      {!decorative ? <span className="sr-only">{ariaLabel}</span> : null}
    </span>
  );
}
