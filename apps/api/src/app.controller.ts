import { Controller, Get } from "@nestjs/common";

@Controller()
export class AppController {
  @Get()
  getServiceInfo() {
    return {
      name: "RowScope API",
      status: "ready",
    };
  }
}
