import { Module } from "@nestjs/common";

import { ConnectionsModule } from "../connections/connections.module.js";
import { ExplorerController } from "./explorer.controller.js";
import { ExplorerService } from "./explorer.service.js";

@Module({
  imports: [ConnectionsModule],
  controllers: [ExplorerController],
  providers: [ExplorerService],
  exports: [ExplorerService],
})
export class ExplorerModule {}
