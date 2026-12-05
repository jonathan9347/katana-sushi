import axios from "axios";

function isRetryableRequestError(error: unknown) {
  if (!axios.isAxiosError(error) || axios.isCancel(error) || error.code === "ERR_CANCELED") {
    return false;
  }

  return !error.response
    || error.code === "ECONNABORTED"
    || error.code === "ETIMEDOUT"
    || [502, 503, 504].includes(error.response.status);
}

async function lookupCommittedResult<T>(
  lookup: () => Promise<T | null>,
  operation: string
): Promise<T | null> {
  try {
    return await lookup();
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) return null;
    console.error(`Unable to verify the result of ${operation}.`, error);
    return null;
  }
}

export async function runIdempotentRequest<T>(
  request: () => Promise<T>,
  lookup: () => Promise<T | null>,
  operation: string
): Promise<T> {
  try {
    return await request();
  } catch (firstError) {
    if (!isRetryableRequestError(firstError)) throw firstError;
    const recovered = await lookupCommittedResult(lookup, operation);
    if (recovered !== null) return recovered;

    try {
      return await request();
    } catch (retryError) {
      if (!isRetryableRequestError(retryError)) throw retryError;
      const recoveredAfterRetry = await lookupCommittedResult(lookup, operation);
      if (recoveredAfterRetry !== null) return recoveredAfterRetry;
      throw retryError;
    }
  }
}

export async function retryIdempotentUpdate<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (!isRetryableRequestError(error)) throw error;
    return request();
  }
}
