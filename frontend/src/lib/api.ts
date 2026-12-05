import axios from "axios";

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function isLocalApiUrl(value: string) {
  try {
    const { hostname } = new URL(value);
    return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname) ||
      (typeof window !== "undefined" && hostname === window.location.hostname);
  } catch {
    return false;
  }
}

function getCandidateBaseUrls() {
  const urls = new Set<string>();
  const configured = import.meta.env.VITE_API_URL?.trim();

  if (import.meta.env.PROD && !configured) {
    throw new Error(
      "Missing VITE_API_URL in production. Set VITE_API_URL in Netlify to your Render backend URL."
    );
  }

  if (configured) {
    urls.add(trimTrailingSlash(configured));
  }

  // Local fallbacks only make sense when the API itself runs on this machine.
  // With a remote VITE_API_URL (for example a Render server that is waking up),
  // a slow first request must not switch the app to a local port with no server.
  if (import.meta.env.DEV && typeof window !== "undefined" && (!configured || isLocalApiUrl(configured))) {
    const protocol = window.location.protocol === "https:" ? "https:" : "http:";
    urls.add(`${protocol}//${window.location.hostname}:5001`);

    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
      urls.add("http://localhost:5001");
      urls.add("http://127.0.0.1:5001");
    }
  }

  return Array.from(urls);
}

const apiBaseUrls = getCandidateBaseUrls();
let activeBaseUrl = apiBaseUrls[0];

export function getActiveApiBaseUrl() {
  return activeBaseUrl;
}

export function resolveBackendImageUrl(imageUrl?: string | null) {
  if (!imageUrl) {
    return null;
  }

  if (/^(data:|blob:|https?:\/\/|\/\/)/i.test(imageUrl)) {
    return imageUrl;
  }

  if (!activeBaseUrl) {
    return imageUrl;
  }

  return new URL(imageUrl, `${trimTrailingSlash(activeBaseUrl)}/`).toString();
}

export function resolveImageUrl(imageUrl?: string | null) {
  if (!imageUrl) {
    return null;
  }

  if (/^(data:|blob:|https?:\/\/|\/\/)/i.test(imageUrl)) {
    return imageUrl;
  }

  if (imageUrl.startsWith("/")) {
    if (imageUrl.startsWith("/uploads/") && import.meta.env.DEV) {
      return resolveBackendImageUrl(imageUrl);
    }

    return imageUrl;
  }

  if (!activeBaseUrl) {
    return imageUrl;
  }

  return new URL(imageUrl, `${trimTrailingSlash(activeBaseUrl)}/`).toString();
}

if (!activeBaseUrl && import.meta.env.PROD) {
  console.error(
    "Missing VITE_API_URL in production. Set VITE_API_URL in Netlify to your Render backend URL."
  );
}

export const api = axios.create({
  baseURL: activeBaseUrl,
  timeout: 10000,
  withCredentials: true
});

api.interceptors.request.use((config) => {
  if (import.meta.env.PROD && !activeBaseUrl) {
    throw new Error(
      "Missing VITE_API_URL in production. Set VITE_API_URL in Netlify to your Render backend URL."
    );
  }

  const token = localStorage.getItem("katana_token");
  config.baseURL = activeBaseUrl;
  const method = config.method?.toUpperCase();
  if (
    ["POST", "PUT", "PATCH", "DELETE"].includes(method ?? "")
    && (config.timeout ?? 10000) <= 10000
  ) {
    config.timeout = 30000;
  }

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    const config = axios.isAxiosError(error) ? error.config : undefined;
    const method = config?.method?.toUpperCase() ?? "GET";
    const isPaymentRequest =
      config?.url === "/api/payments/create-intent" ||
      config?.url === "/api/payments/verify";
    const canRetryOnNextBaseUrl =
      axios.isAxiosError(error) &&
      !error.response &&
      config &&
      (method === "GET" || config.url === "/api/auth/login" || isPaymentRequest);

    if (canRetryOnNextBaseUrl) {
      const currentIndex = apiBaseUrls.indexOf(activeBaseUrl);
      const nextBaseUrl = apiBaseUrls[currentIndex + 1];

      if (nextBaseUrl) {
        activeBaseUrl = nextBaseUrl;
        config.baseURL = nextBaseUrl;
        return api.request(config);
      }
    }

    if (status === 401 && window.location.pathname !== "/staff/login") {
      localStorage.removeItem("katana_token");
      localStorage.removeItem("katana_role");
      localStorage.removeItem("katana_user");
      window.location.href = "/staff/login";
    }

    return Promise.reject(error);
  }
);
