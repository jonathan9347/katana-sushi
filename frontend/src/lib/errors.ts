import axios from "axios";

export function getApiErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return "The request timed out. Check the connection and try again.";
    }

    if (error.code === "ERR_NETWORK") {
      return "The server could not be reached. Check the connection and try again.";
    }

    const data = error.response?.data;

    if (typeof data === "string" && data.trim()) {
      return data;
    }

    if (data && typeof data === "object") {
      const record = data as { message?: string; success?: boolean };

      if (record.message) {
        return record.message;
      }
    }
  }

  if (error instanceof Error && error.message && !error.message.startsWith("Request failed with status code")) {
    return error.message;
  }

  return fallback;
}
