import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from "@nestjs/common";
import type {
  SavedVisualQuery,
  SavedVisualQueryCreateInput,
  SavedVisualQueryDeleteResponse,
  SavedVisualQueryUpdateInput,
  VisualQueryExecuteRequest,
  VisualQueryExecuteResponse,
  VisualQueryPreviewResponse,
} from "@rowscope/shared-types";
import {
  connectionIdSchema,
  savedVisualQueryCreateSchema,
  savedVisualQueryDeleteResponseSchema,
  savedVisualQueryListQuerySchema,
  savedVisualQueryParamsSchema,
  savedVisualQueryUpdateSchema,
  sqlDatabaseParamSchema,
  visualQueryDefinitionSchema,
  visualQueryExecuteRequestSchema,
  type SavedVisualQueryListQuery,
} from "@rowscope/validators";

import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { QueryBuilderService } from "./query-builder.service.js";

@Controller("connections/:connectionId")
export class QueryBuilderController {
  constructor(@Inject(QueryBuilderService) private readonly builder: QueryBuilderService) {}

  @Get("visual-queries")
  list(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Query(new ZodValidationPipe(savedVisualQueryListQuerySchema)) query: SavedVisualQueryListQuery,
  ): SavedVisualQuery[] {
    return this.builder.list(connectionId, query.database);
  }

  @Post("visual-queries")
  create(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Body(new ZodValidationPipe(savedVisualQueryCreateSchema)) body: SavedVisualQueryCreateInput,
  ): Promise<SavedVisualQuery> {
    return this.builder.create(connectionId, body);
  }

  @Put("visual-queries/:queryId")
  update(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("queryId", new ZodValidationPipe(savedVisualQueryParamsSchema.shape.queryId))
    queryId: string,
    @Body(new ZodValidationPipe(savedVisualQueryUpdateSchema)) body: SavedVisualQueryUpdateInput,
  ): Promise<SavedVisualQuery> {
    return this.builder.update(connectionId, queryId, body);
  }

  @Post("visual-queries/:queryId/duplicate")
  duplicate(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("queryId", new ZodValidationPipe(savedVisualQueryParamsSchema.shape.queryId))
    queryId: string,
  ): SavedVisualQuery {
    return this.builder.duplicate(connectionId, queryId);
  }

  @Delete("visual-queries/:queryId")
  delete(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("queryId", new ZodValidationPipe(savedVisualQueryParamsSchema.shape.queryId))
    queryId: string,
  ): SavedVisualQueryDeleteResponse {
    this.builder.delete(connectionId, queryId);

    return savedVisualQueryDeleteResponseSchema.parse({ deleted: true });
  }

  @Post("databases/:databaseName/visual-queries/preview")
  preview(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(sqlDatabaseParamSchema)) databaseName: string,
    @Body(new ZodValidationPipe(visualQueryDefinitionSchema))
    definition: VisualQueryExecuteRequest["query"],
  ): Promise<VisualQueryPreviewResponse> {
    return this.builder.preview(connectionId, databaseName, definition);
  }

  @Post("databases/:databaseName/visual-queries/execute")
  execute(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(sqlDatabaseParamSchema)) databaseName: string,
    @Body(new ZodValidationPipe(visualQueryExecuteRequestSchema)) body: VisualQueryExecuteRequest,
  ): Promise<VisualQueryExecuteResponse> {
    return this.builder.execute(connectionId, databaseName, body);
  }
}
