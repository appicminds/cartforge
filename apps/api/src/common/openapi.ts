import { applyDecorators } from "@nestjs/common";
import { ApiBody } from "@nestjs/swagger";
import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import { z, type ZodType } from "zod";

/**
 * Documents a request body in OpenAPI from the same Zod schema the endpoint
 * validates with (BE-001: docs generated from actual contracts, not by hand).
 */
export function ApiZodBody(schema: ZodType, description?: string) {
  const json = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
    target: "openapi-3.0",
  }) as Record<string, unknown>;
  return applyDecorators(ApiBody({ schema: json, description, required: true }));
}

/**
 * A multipart form: the Zod schema's text fields, plus an array of files under
 * `files` (e.g. review photos).
 */
export function ApiZodMultipartBody(
  schema: ZodType,
  files: { field: string; max: number; description: string },
) {
  const json = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
    target: "openapi-3.0",
  }) as { properties?: Record<string, SchemaObject>; required?: string[] };
  return applyDecorators(
    ApiBody({
      required: true,
      schema: {
        type: "object",
        required: json.required,
        properties: {
          ...json.properties,
          [files.field]: {
            type: "array",
            maxItems: files.max,
            items: { type: "string", format: "binary" },
            description: files.description,
          },
        },
      },
    }),
  );
}
