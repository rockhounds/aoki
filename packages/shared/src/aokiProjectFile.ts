import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { AokiProjectFile, AOKI_PROJECT_FILE_SCHEMA_URL } from "@aoki/contracts/aokiProjectFile";

import { fromLenientJson } from "./schemaJson.ts";

export const AokiProjectFileFromJson = fromLenientJson(AokiProjectFile);

const decodeAokiProjectFile = Schema.decodeExit(AokiProjectFileFromJson);

export function parseAokiProjectFile(contents: string): AokiProjectFile | null {
  const decoded = decodeAokiProjectFile(contents);
  return Exit.isSuccess(decoded) ? decoded.value : null;
}

export function buildAokiProjectFileJsonSchema(): Record<string, unknown> {
  const document = Schema.toJsonSchemaDocument(AokiProjectFile, { onExcessProperty: "error" });
  const jsonSchema: Record<string, unknown> = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: AOKI_PROJECT_FILE_SCHEMA_URL,
    ...document.schema,
  };
  if (document.definitions && Object.keys(document.definitions).length > 0) {
    jsonSchema.$defs = document.definitions;
  }
  return jsonSchema;
}
