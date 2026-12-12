import { useLayoutEffect, useState } from "react";

function getMotionDuration(variable: string) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
  const value = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  const duration = Number.parseFloat(value);
  if (!Number.isFinite(duration)) return 0;
  return value.endsWith("ms") ? duration : duration * 1000;
}

export function useMotionPresence(open: boolean, exitDurationToken: string) {
  const [present, setPresent] = useState(open);
  const [exiting, setExiting] = useState(false);

  useLayoutEffect(() => {
    if (open) {
      setPresent(true);
      setExiting(false);
      return;
    }
    if (!present) return;

    setExiting(true);
    const timer = window.setTimeout(() => {
      setPresent(false);
      setExiting(false);
    }, getMotionDuration(exitDurationToken));
    return () => window.clearTimeout(timer);
  }, [exitDurationToken, open, present]);

  return { present, exiting };
}
