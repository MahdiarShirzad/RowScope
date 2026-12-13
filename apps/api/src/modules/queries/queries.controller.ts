import { Body, Controller, Delete, Get, Inject, Param, Post, Query } from "@nestjs/common";
import type {
  SqlCancelResponse,
  SqlClearHistoryResponse,
  SqlExecuteRequest,
  SqlExecutionResponse,
  SqlHistoryEntry,
} from "@rowscope/shared-types";
import {
  connectionIdSchema,
  sqlCancelParamsSchema,
  sqlClearHistoryQuerySchema,
  sqlDatabaseParamSchema,
  sqlExecuteRequestSchema,
  sqlHistoryQuerySchema,
  type SqlClearHistoryQuery,
  type SqlHistoryQuery,
} from "@rowscope/validators";

import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { QueryHistoryRepository } from "./query-history-repository.js";
import { SqlExecutionService } from "./sql-execution.service.js";

@Controller("connections/:connectionId")
export class QueriesController {
  constructor(
    @Inject(SqlExecutionService) private readonly execution: SqlExecutionService,
    @Inject(QueryHistoryRepository) private readonly history: QueryHistoryRepository,
  ) {}

  @Post("databases/:databaseName/queries")
  execute(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(sqlDatabaseParamSchema)) databaseName: string,
    @Body(new ZodValidationPipe(sqlExecuteRequestSchema)) body: SqlExecuteRequest,
  ): Promise<SqlExecutionResponse> {
    return this.execution.execute(connectionId, databaseName, body);
  }

  @Post("databases/:databaseName/queries/:executionId/cancel")
  cancel(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Param("databaseName", new ZodValidationPipe(sqlDatabaseParamSchema)) databaseName: string,
    @Param("executionId", new ZodValidationPipe(sqlCancelParamsSchema.shape.executionId))
    executionId: string,
  ): Promise<SqlCancelResponse> {
    return this.execution.cancel(connectionId, databaseName, executionId);
  }

  @Get("query-history")
  listHistory(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Query(new ZodValidationPipe(sqlHistoryQuerySchema)) query: SqlHistoryQuery,
  ): SqlHistoryEntry[] {
    return this.history.list({ connectionId, ...query });
  }

  @Delete("query-history")
  clearHistory(
    @Param("connectionId", new ZodValidationPipe(connectionIdSchema)) connectionId: string,
    @Query(new ZodValidationPipe(sqlClearHistoryQuerySchema)) query: SqlClearHistoryQuery,
  ): SqlClearHistoryResponse {
    return { deleted: this.history.clear({ connectionId, ...query }) };
  }
}
