import { Module } from "@nestjs/common";

import { ConnectionsModule } from "../connections/connections.module.js";
import { ExplorerModule } from "../explorer/explorer.module.js";
import { QueriesController } from "./queries.controller.js";
import { QueryHistoryRepository } from "./query-history-repository.js";
import { SqlExecutionService } from "./sql-execution.service.js";

@Module({
  imports: [ConnectionsModule, ExplorerModule],
  controllers: [QueriesController],
  providers: [QueryHistoryRepository, SqlExecutionService],
  exports: [SqlExecutionService],
})
export class QueriesModule {}
