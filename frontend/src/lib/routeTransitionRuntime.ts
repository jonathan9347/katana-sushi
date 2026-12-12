type RouteDirection = "forward" | "back" | "replace";

type NativeViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => { finished: Promise<void> };
};

type RouteTransitionRuntime = {
  ready: boolean;
  historyIndex: number | null;
  installed: boolean;
  pendingResolve: (() => void) | null;
  pendingTimer: number | null;
};

declare global {
  interface Window {
    __katanaRouteTransitionRuntime?: RouteTransitionRuntime;
  }
}

function getRuntime() {
  if (!window.__katanaRouteTransitionRuntime) {
    window.__katanaRouteTransitionRuntime = {
      ready: false,
      historyIndex: null,
      installed: false,
      pendingResolve: null,
      pendingTimer: null
    };
  }
  return window.__katanaRouteTransitionRuntime;
}

function getHistoryIndex() {
  const index = window.history.state?.idx;
  return typeof index === "number" ? index : null;
}

function isLocalNavigationUrl(url?: string | URL | null) {
  if (url == null) return true;
  if (url instanceof URL) return url.origin === window.location.origin;
  return url.startsWith("/") || url.startsWith("?") || url.startsWith("#");
}

function finishPendingTransition(runtime: RouteTransitionRuntime) {
  if (runtime.pendingTimer !== null) {
    window.clearTimeout(runtime.pendingTimer);
    runtime.pendingTimer = null;
  }
  const resolve = runtime.pendingResolve;
  runtime.pendingResolve = null;
  resolve?.();
}

function startRouteTransition(direction: RouteDirection) {
  const runtime = getRuntime();
  document.documentElement.dataset.routeDirection = direction;
  const transitionDocument = document as NativeViewTransitionDocument;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!runtime.ready || reduceMotion || !transitionDocument.startViewTransition) {
    if (runtime.pendingResolve) finishPendingTransition(runtime);
    return;
  }

  finishPendingTransition(runtime);
  try {
    const transition = transitionDocument.startViewTransition(
      () => new Promise<void>((resolve) => {
        runtime.pendingResolve = resolve;
        runtime.pendingTimer = window.setTimeout(
          () => finishPendingTransition(runtime),
          400
        );
      })
    );
    void transition.finished.catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Route view transition failed.", error);
    });
  } catch (error) {
    finishPendingTransition(runtime);
    console.error("Route view transition could not start.", error);
  }
}

export function installRouteTransitionRuntime() {
  const runtime = getRuntime();
  if (runtime.installed) return;
  runtime.installed = true;
  window.history.scrollRestoration = "manual";

  const originalPushState = window.history.pushState;
  window.history.pushState = function (data, unused, url) {
    if (runtime.ready && isLocalNavigationUrl(url)) startRouteTransition("forward");
    return originalPushState.call(this, data, unused, url);
  };

  const originalReplaceState = window.history.replaceState;
  window.history.replaceState = function (data, unused, url) {
    if (runtime.ready && isLocalNavigationUrl(url)) startRouteTransition("replace");
    return originalReplaceState.call(this, data, unused, url);
  };

  const onPopState = () => {
    if (!runtime.ready) return;
    const nextIndex = getHistoryIndex();
    const direction = nextIndex !== null &&
      runtime.historyIndex !== null &&
      nextIndex < runtime.historyIndex
      ? "back"
      : "forward";
    startRouteTransition(direction);
  };
  window.addEventListener("popstate", onPopState);
}

export function notifyRouteCommitted() {
  const runtime = getRuntime();
  runtime.ready = true;
  runtime.historyIndex = getHistoryIndex();
  finishPendingTransition(runtime);
}
