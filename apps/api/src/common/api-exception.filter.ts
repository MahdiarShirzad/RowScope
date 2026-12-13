import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import type { ApiErrorResponse } from "@rowscope/shared-types";
import type { Request, Response } from "express";

interface DescribedError {
  statusCode: number;
  message: string | string[];
  error: string;
  code?: string;
  position?: number;
}

/**
 * Normalizes every error into the shared `ApiErrorResponse` shape. Unexpected
 * errors become a generic 500 so internal details (including connection strings
 * or credentials) can never leak through an API response.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  readonly #logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();

    const described = this.#describe(exception);

    const body: ApiErrorResponse = {
      statusCode: described.statusCode,
      message: described.message,
      error: described.error,
      ...(described.code ? { code: described.code } : {}),
      ...(described.position ? { position: described.position } : {}),
      path: request.originalUrl,
      timestamp: new Date().toISOString(),
    };

    response.status(described.statusCode).json(body);
  }

  #describe(exception: unknown): DescribedError {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const payload = exception.getResponse();
      const fallbackError = HttpStatus[statusCode] ?? "Error";

      if (typeof payload === "string") {
        return { statusCode, message: payload, error: fallbackError };
      }

      if (typeof payload === "object" && payload !== null) {
        const record = payload as Record<string, unknown>;
        const message = this.#normalizeMessage(record.message, exception.message);
        const error = typeof record.error === "string" ? record.error : fallbackError;
        const code = typeof record.code === "string" ? record.code : undefined;
        const position =
          typeof record.position === "number" && Number.isInteger(record.position)
            ? record.position
            : undefined;

        return {
          statusCode,
          message,
          error,
          ...(code ? { code } : {}),
          ...(position ? { position } : {}),
        };
      }

      return { statusCode, message: exception.message, error: fallbackError };
    }

    // Log the error type only. Unknown errors could carry sensitive payloads.
    this.#logger.error(
      `Unhandled API error (${exception instanceof Error ? exception.name : typeof exception}).`,
    );

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: "Internal server error.",
      error: "Internal Server Error",
    };
  }

  #normalizeMessage(message: unknown, fallback: string): string | string[] {
    if (typeof message === "string") {
      return message;
    }

    if (Array.isArray(message) && message.every((entry) => typeof entry === "string")) {
      return message;
    }

    return fallback;
  }
}
