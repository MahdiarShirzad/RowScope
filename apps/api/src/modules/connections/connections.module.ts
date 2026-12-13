import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { ConnectionTester } from "./connection-tester.js";
import { ConnectionsController } from "./connections.controller.js";
import { ConnectionService } from "./connections.service.js";
import { CREDENTIAL_STORE } from "./credentials/credential-store.js";
import { KeyringCredentialStore } from "./credentials/keyring-credential-store.js";
import { ConnectionRepository } from "./metadata/connection-repository.js";
import { MetadataDatabase } from "./metadata/metadata-database.js";
import { ConnectionPoolManager } from "./pool-manager.js";

@Module({
  controllers: [ConnectionsController],
  providers: [
    {
      provide: MetadataDatabase,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new MetadataDatabase(config.getOrThrow<string>("ROWSCOPE_DATA_DIR")),
    },
    ConnectionRepository,
    {
      provide: CREDENTIAL_STORE,
      useClass: KeyringCredentialStore,
    },
    ConnectionTester,
    ConnectionPoolManager,
    ConnectionService,
  ],
  exports: [ConnectionService, ConnectionPoolManager, MetadataDatabase],
})
export class ConnectionsModule {}
