import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import type {
  DataDeleteRequest,
  DataDeleteResponse,
  DataInsertRequest,
  DataMutationResponse,
  DataRowsResponse,
  DataUpdateRequest,
} from "@rowscope/shared-types";
import {
  connectionIdSchema,
  databaseNameSchema,
  dataDeleteRequestSchema,
  dataInsertRequestSchema,
  dataRowsQuerySchema,
  dataUpdateRequestSchema,
  relationNameSchema,
  schemaNameSchema,
  type DataRowsQuery,
} from "@rowscope/validators";

import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { DataMutationsService } from "./data-mutations.service.js";
import { DataService } from "./data.service.js";

/**
 * Record browsing and single-record mutations. There is deliberately no endpoint
 * that accepts SQL, a WHERE clause, or a bulk operation.
 */
@Controller("connections/:connectionId/databases")
export class DataController {
  constructor(
    @Inject(DataService) private readonly data: DataService,
    @Inject(DataMutationsService) private readonly mutations: DataMutationsService,
  ) {}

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

  @Post(":databaseName/schemas/:schemaName/relations/:relationName/rows")
  insert(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(databaseNameSchema)) databaseName: string,
    @Param("schemaName", new ZodValidationPipe(schemaNameSchema)) schemaName: string,
    @Param("relationName", new ZodValidationPipe(relationNameSchema)) relationName: string,
    @Body(new ZodValidationPipe(dataInsertRequestSchema)) body: DataInsertRequest,
  ): Promise<DataMutationResponse> {
    return this.mutations.insert(connectionId, databaseName, schemaName, relationName, body);
  }

  @Patch(":databaseName/schemas/:schemaName/relations/:relationName/rows")
  update(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(databaseNameSchema)) databaseName: string,
    @Param("schemaName", new ZodValidationPipe(schemaNameSchema)) schemaName: string,
    @Param("relationName", new ZodValidationPipe(relationNameSchema)) relationName: string,
    @Body(new ZodValidationPipe(dataUpdateRequestSchema)) body: DataUpdateRequest,
  ): Promise<DataMutationResponse> {
    return this.mutations.update(connectionId, databaseName, schemaName, relationName, body);
  }

  @Delete(":databaseName/schemas/:schemaName/relations/:relationName/rows")
  delete(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(databaseNameSchema)) databaseName: string,
    @Param("schemaName", new ZodValidationPipe(schemaNameSchema)) schemaName: string,
    @Param("relationName", new ZodValidationPipe(relationNameSchema)) relationName: string,
    @Body(new ZodValidationPipe(dataDeleteRequestSchema)) body: DataDeleteRequest,
  ): Promise<DataDeleteResponse> {
    return this.mutations.delete(connectionId, databaseName, schemaName, relationName, body);
  }
}
