import { healthResponseSchema } from "@rowscope/validators";
import { describe, expect, it } from "vitest";

import { APP_VERSION, SERVICE_ID } from "../../config/app.constants.js";
import { HealthController } from "./health.controller.js";

describe("HealthController", () => {
  it("returns a response that satisfies the shared health contract", () => {
    const response = new HealthController().getHealth();

    expect(healthResponseSchema.safeParse(response).success).toBe(true);
    expect(response.status).toBe("ok");
    expect(response.service).toBe(SERVICE_ID);
    expect(response.version).toBe(APP_VERSION);
    expect(response.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });
});
