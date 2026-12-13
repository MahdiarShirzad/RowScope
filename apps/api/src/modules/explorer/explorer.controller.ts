import { Controller, Get, Header, Inject, Param, Query } from "@nestjs/common";
import type {
  DatabaseInfo,
  RelationStructure,
  RelationSummary,
  SchemaInfo,
} from "@rowscope/shared-types";
import {
  connectionIdSchema,
  databaseListQuerySchema,
  databaseNameSchema,
  relationNameSchema,
  schemaListQuerySchema,
  schemaNameSchema,
  type DatabaseListQuery,
  type SchemaListQuery,
} from "@rowscope/validators";

import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { ExplorerService } from "./explorer.service.js";

/**
 * Read-only metadata endpoints. There is deliberately no endpoint that executes
 * user SQL or reads table rows.
 */
@Controller("connections/:connectionId/databases")
export class ExplorerController {
  constructor(@Inject(ExplorerService) private readonly explorer: ExplorerService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  databases(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Query(new ZodValidationPipe(databaseListQuerySchema)) query: DatabaseListQuery,
  ): Promise<DatabaseInfo[]> {
    return this.explorer.databases(connectionId, query.includeTemplates);
  }

  @Get(":databaseName/schemas")
  @Header("Cache-Control", "no-store")
  schemas(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(databaseNameSchema)) databaseName: string,
    @Query(new ZodValidationPipe(schemaListQuerySchema)) query: SchemaListQuery,
  ): Promise<SchemaInfo[]> {
    return this.explorer.schemas(connectionId, databaseName, query.includeSystem);
  }

  @Get(":databaseName/schemas/:schemaName/relations")
  @Header("Cache-Control", "no-store")
  relations(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(databaseNameSchema)) databaseName: string,
    @Param("schemaName", new ZodValidationPipe(schemaNameSchema)) schemaName: string,
  ): Promise<RelationSummary[]> {
    return this.explorer.relations(connectionId, databaseName, schemaName);
  }

  @Get(":databaseName/schemas/:schemaName/relations/:relationName/structure")
  @Header("Cache-Control", "no-store")
  structure(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(databaseNameSchema)) databaseName: string,
    @Param("schemaName", new ZodValidationPipe(schemaNameSchema)) schemaName: string,
    @Param("relationName", new ZodValidationPipe(relationNameSchema)) relationName: string,
  ): Promise<RelationStructure> {
    return this.explorer.structure(connectionId, databaseName, schemaName, relationName);
  }
}
