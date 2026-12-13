import { Module } from "@nestjs/common";

import { ExplorerModule } from "../explorer/explorer.module.js";
import { DataController } from "./data.controller.js";
import { DataService } from "./data.service.js";

@Module({
  imports: [ExplorerModule],
  controllers: [DataController],
  providers: [DataService],
})
export class DataModule {}
