import { Controller, Get, Header } from "@nestjs/common";
import type { HealthResponse } from "@rowscope/shared-types";

import { APP_VERSION, SERVICE_ID } from "../../config/app.constants.js";

@Controller("health")
export class HealthController {
  @Get()
  @Header("Cache-Control", "no-store")
  getHealth(): HealthResponse {
    return {
      status: "ok",
      service: SERVICE_ID,
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }
}
