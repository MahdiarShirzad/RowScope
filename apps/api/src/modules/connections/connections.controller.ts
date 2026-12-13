import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
} from "@nestjs/common";
import type {
  ConnectionStatusResponse,
  ConnectionSummary,
  ConnectionTestResult,
} from "@rowscope/shared-types";
import {
  connectionIdSchema,
  createConnectionSchema,
  testConnectionSchema,
  updateConnectionSchema,
  type ConnectionTestInput,
  type ConnectionWriteInput,
} from "@rowscope/validators";

import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { ConnectionService } from "./connections.service.js";

@Controller("connections")
export class ConnectionsController {
  constructor(@Inject(ConnectionService) private readonly connections: ConnectionService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(): Promise<ConnectionSummary[]> {
    return this.connections.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(createConnectionSchema)) body: ConnectionWriteInput,
  ): Promise<ConnectionSummary> {
    return this.connections.create(body);
  }

  @Post("test")
  @HttpCode(HttpStatus.OK)
  test(
    @Body(new ZodValidationPipe(testConnectionSchema)) body: ConnectionTestInput,
  ): Promise<ConnectionTestResult> {
    return this.connections.test(body);
  }

  @Put(":id")
  update(
    @Param("id", new ZodValidationPipe(connectionIdSchema)) id: string,
    @Body(new ZodValidationPipe(updateConnectionSchema)) body: ConnectionWriteInput,
  ): Promise<ConnectionSummary> {
    return this.connections.update(id, body);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param("id", new ZodValidationPipe(connectionIdSchema)) id: string): Promise<void> {
    await this.connections.delete(id);
  }

  @Post(":id/connect")
  @HttpCode(HttpStatus.OK)
  connect(
    @Param("id", new ZodValidationPipe(connectionIdSchema)) id: string,
  ): Promise<ConnectionStatusResponse> {
    return this.connections.connect(id);
  }

  @Post(":id/disconnect")
  @HttpCode(HttpStatus.OK)
  disconnect(
    @Param("id", new ZodValidationPipe(connectionIdSchema)) id: string,
  ): Promise<ConnectionStatusResponse> {
    return this.connections.disconnect(id);
  }

  @Get(":id/status")
  @Header("Cache-Control", "no-store")
  status(
    @Param("id", new ZodValidationPipe(connectionIdSchema)) id: string,
  ): ConnectionStatusResponse {
    return this.connections.status(id);
  }
}
