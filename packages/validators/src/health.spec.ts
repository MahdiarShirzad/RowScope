import { describe, expect, it } from "vitest";

import { healthResponseSchema } from "./health.js";

const validResponse = {
  status: "ok",
  service: "rowscope-api",
  version: "0.1.0",
  timestamp: "2026-01-01T00:00:00.000Z",
  uptimeSeconds: 12,
};

describe("healthResponseSchema", () => {
  it("accepts a valid health response", () => {
    const result = healthResponseSchema.safeParse(validResponse);

    expect(result.success).toBe(true);
  });

  it("rejects an unexpected status", () => {
    const result = healthResponseSchema.safeParse({ ...validResponse, status: "degraded" });

    expect(result.success).toBe(false);
  });

  it("rejects a non-ISO timestamp", () => {
    const result = healthResponseSchema.safeParse({ ...validResponse, timestamp: "yesterday" });

    expect(result.success).toBe(false);
  });

  it("rejects negative uptime", () => {
    const result = healthResponseSchema.safeParse({ ...validResponse, uptimeSeconds: -1 });

    expect(result.success).toBe(false);
  });
});
