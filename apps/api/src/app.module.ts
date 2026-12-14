import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER } from "@nestjs/core";

import { AppController } from "./app.controller.js";
import { ApiExceptionFilter } from "./common/api-exception.filter.js";
import { validateEnvironment } from "./config/env.validation.js";
import { ConnectionsModule } from "./modules/connections/connections.module.js";
import { DataModule } from "./modules/data/data.module.js";
import { ExplorerModule } from "./modules/explorer/explorer.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { QueriesModule } from "./modules/queries/queries.module.js";
import { QueryBuilderModule } from "./modules/query-builder/query-builder.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: [".env.local", ".env"],
      validate: validateEnvironment,
    }),
    HealthModule,
    ConnectionsModule,
    ExplorerModule,
    DataModule,
    QueriesModule,
    QueryBuilderModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
  ],
})
export class AppModule {}
