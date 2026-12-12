import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { notifyRouteCommitted } from "../../lib/routeTransitionRuntime";

type ScrollPosition = { x: number; y: number };
type PreviousRoute = { key: string; historyIndex: number | null };

const scrollPositions = new Map<string, ScrollPosition>();

function getHistoryIndex() {
  const index = window.history.state?.idx;
  return typeof index === "number" ? index : null;
}

export function RouteMotion({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const historyIndex = getHistoryIndex();
  const previousRoute = useRef<PreviousRoute | null>(null);
  const previous = previousRoute.current;
  const isBackNavigation = navigationType === "POP" &&
    previous !== null &&
    previous.historyIndex !== null &&
    historyIndex !== null &&
    historyIndex < previous.historyIndex;
  const direction = !previous
    ? "initial"
    : navigationType === "REPLACE"
      ? "replace"
      : isBackNavigation
        ? "back"
        : "forward";

  useLayoutEffect(() => {
    const prior = previousRoute.current;
    if (prior && prior.key !== location.key) {
      if (navigationType === "POP") {
        const destination = scrollPositions.get(location.key);
        window.scrollTo(destination?.x ?? 0, destination?.y ?? 0);
      } else {
        window.scrollTo(0, 0);
      }
    }

    previousRoute.current = { key: location.key, historyIndex };
    notifyRouteCommitted();
  }, [historyIndex, location.key, navigationType]);

  useLayoutEffect(() => {
    const saveScrollPosition = () => {
      scrollPositions.set(location.key, { x: window.scrollX, y: window.scrollY });
    };
    window.addEventListener("scroll", saveScrollPosition, { passive: true });
    return () => window.removeEventListener("scroll", saveScrollPosition);
  }, [location.key]);

  return (
    <div
      key={location.key}
      className={`app-route-motion${direction === "initial" ? "" : ` app-route-motion--${direction}`}`}
      data-route-motion={direction}
    >
      {children}
    </div>
  );
}
