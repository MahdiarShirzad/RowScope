import { Controller, Get } from "@nestjs/common";

import { APP_NAME } from "./config/app.constants.js";

@Controller()
export class AppController {
  @Get()
  getServiceInfo() {
    return {
      name: APP_NAME,
      status: "ready",
    };
  }
}
