import { AxiosError } from "axios";
import { expect, test } from "@playwright/test";
import { retryIdempotentUpdate, runIdempotentRequest } from "../src/lib/safeApiRequest";

test("an idempotent request recovers a committed result without retrying", async () => {
  let requests = 0;
  let lookups = 0;

  const result = await runIdempotentRequest(
    async () => {
      requests += 1;
      throw new AxiosError("timeout", "ECONNABORTED");
    },
    async () => {
      lookups += 1;
      return { id: "committed" };
    },
    "test operation"
  );

  expect(result).toEqual({ id: "committed" });
  expect(requests).toBe(1);
  expect(lookups).toBe(1);
});

test("an idempotent request retries once after a timeout and checks the result again", async () => {
  let requests = 0;
  let lookups = 0;

  const result = await runIdempotentRequest(
    async () => {
      requests += 1;
      if (requests === 1) throw new AxiosError("timeout", "ECONNABORTED");
      return { id: "committed" };
    },
    async () => {
      lookups += 1;
      return null;
    },
    "test operation"
  );

  expect(result).toEqual({ id: "committed" });
  expect(requests).toBe(2);
  expect(lookups).toBe(1);
});

test("bill-print persistence retries only its update request", async () => {
  let requests = 0;

  const result = await retryIdempotentUpdate(async () => {
    requests += 1;
    if (requests === 1) throw new AxiosError("timeout", "ECONNABORTED");
    return "saved";
  });

  expect(result).toBe("saved");
  expect(requests).toBe(2);
});
