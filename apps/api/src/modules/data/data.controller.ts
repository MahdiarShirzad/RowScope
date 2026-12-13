import { Controller, Get, Header, Inject, Param, Query } from "@nestjs/common";
import type { DataRowsResponse } from "@rowscope/shared-types";
import {
  connectionIdSchema,
  databaseNameSchema,
  dataRowsQuerySchema,
  relationNameSchema,
  schemaNameSchema,
  type DataRowsQuery,
} from "@rowscope/validators";

import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { DataService } from "./data.service.js";

/**
 * Read-only record endpoints. There is deliberately no write endpoint and no
 * endpoint that accepts SQL.
 */
@Controller("connections/:connectionId/databases")
export class DataController {
  constructor(@Inject(DataService) private readonly data: DataService) {}

  @Get(":databaseName/schemas/:schemaName/relations/:relationName/rows")
  @Header("Cache-Control", "no-store")
  rows(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(databaseNameSchema)) databaseName: string,
    @Param("schemaName", new ZodValidationPipe(schemaNameSchema)) schemaName: string,
    @Param("relationName", new ZodValidationPipe(relationNameSchema)) relationName: string,
    @Query(new ZodValidationPipe(dataRowsQuerySchema)) query: DataRowsQuery,
  ): Promise<DataRowsResponse> {
    return this.data.rows(connectionId, databaseName, schemaName, relationName, query);
  }
}
