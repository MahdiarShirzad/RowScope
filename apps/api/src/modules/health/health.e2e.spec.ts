import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { API_ROUTES } from "@rowscope/shared-types";
import { healthResponseSchema } from "@rowscope/validators";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "../../app.module.js";

describe("GET /api/health (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns 200 with a valid health payload", async () => {
    const response = await request(app.getHttpServer()).get(API_ROUTES.health).expect(200);

    const parsed = healthResponseSchema.safeParse(response.body);

    expect(parsed.success).toBe(true);
  });

  it("does not cache health responses", async () => {
    const response = await request(app.getHttpServer()).get(API_ROUTES.health).expect(200);

    expect(response.headers["cache-control"]).toBe("no-store");
  });
});
