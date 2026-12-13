import { BadRequestException, type PipeTransform } from "@nestjs/common";
import type { z } from "zod";

/**
 * Validates and transforms a request value with a shared Zod schema. Backend
 * validation is authoritative; the browser only mirrors these rules for UX.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);

    if (!result.success) {
      const issues = result.error.issues.map((issue) =>
        issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
      );

      throw new BadRequestException(issues.length > 0 ? issues : "The request body is invalid.");
    }

    return result.data;
  }
}
