import { Module } from "@nestjs/common";

import { ExplorerModule } from "../explorer/explorer.module.js";
import { DataMutationsService } from "./data-mutations.service.js";
import { DataController } from "./data.controller.js";
import { DataService } from "./data.service.js";

@Module({
  imports: [ExplorerModule],
  controllers: [DataController],
  providers: [DataService, DataMutationsService],
})
export class DataModule {}
