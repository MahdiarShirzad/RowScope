import { Module } from "@nestjs/common";

import { ConnectionsModule } from "../connections/connections.module.js";
import { ExplorerModule } from "../explorer/explorer.module.js";
import { QueriesModule } from "../queries/queries.module.js";
import { QueryBuilderController } from "./query-builder.controller.js";
import { QueryBuilderService } from "./query-builder.service.js";
import { SavedQueryRepository } from "./saved-query-repository.js";

@Module({
  imports: [ConnectionsModule, ExplorerModule, QueriesModule],
  controllers: [QueryBuilderController],
  providers: [QueryBuilderService, SavedQueryRepository],
})
export class QueryBuilderModule {}
