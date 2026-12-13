import { describe, expect, it } from "vitest";

import {
  databaseInfoSchema,
  databaseListQuerySchema,
  databaseNameSchema,
  indexKeyColumnSchema,
  relationNameSchema,
  relationStructureSchema,
  schemaListQuerySchema,
  schemaNameSchema,
} from "./explorer.js";

const structure = {
  schema: "app",
  name: "orders",
  kind: "table" as const,
  owner: "postgres",
  estimatedRows: 12,
  totalSizeBytes: 8192,
  comment: null,
  viewDefinition: null,
  columns: [
    {
      name: "status",
      ordinalPosition: 1,
      dataType: "app.order_status",
      underlyingType: "app.order_status",
      typeName: "order_status",
      typeSchema: "app",
      typeKind: "enum" as const,
      isArray: false,
      nullable: false,
      defaultValue: "'pending'::app.order_status",
      isIdentity: false,
      identityGeneration: null,
      isGenerated: false,
      generatedKind: null,
      isPrimaryKey: false,
    },
  ],
  primaryKey: { name: "orders_pkey", columns: ["id"] },
  foreignKeys: [
    {
      name: "orders_customer_fk",
      sourceSchema: "app",
      sourceRelation: "orders",
      sourceColumns: ["customer_id"],
      referencedSchema: "app",
      referencedRelation: "customers",
      referencedColumns: ["id"],
      onUpdate: "cascade" as const,
      onDelete: "restrict" as const,
      matchType: "simple" as const,
      deferrable: false,
      initiallyDeferred: false,
      definition: "FOREIGN KEY (customer_id) REFERENCES app.customers(id)",
    },
  ],
  indexes: [
    {
      name: "orders_lower_notes_idx",
      method: "btree",
      unique: false,
      primary: false,
      columns: [
        { name: null, expression: "lower(notes)", ordinalPosition: 1 },
        { name: "customer_id", expression: null, ordinalPosition: 2 },
      ],
      includedColumns: ["total"],
      predicate: "status = 'paid'",
      definition: "CREATE INDEX ...",
    },
  ],
  constraints: [
    {
      name: "orders_total_positive",
      type: "check" as const,
      columns: ["total"],
      definition: "CHECK (total >= 0)",
      deferrable: false,
      initiallyDeferred: false,
      validated: true,
      referencedSchema: null,
      referencedRelation: null,
      referencedColumns: [],
    },
  ],
};

describe("database explorer validation", () => {
  it("defaults list filters to hiding templates and system schemas", () => {
    expect(databaseListQuerySchema.parse({})).toEqual({ includeTemplates: false });
    expect(databaseListQuerySchema.parse({ includeTemplates: "true" })).toEqual({
      includeTemplates: true,
    });
    expect(schemaListQuerySchema.parse({})).toEqual({ includeSystem: false });
    expect(schemaListQuerySchema.parse({ includeSystem: "true" })).toEqual({ includeSystem: true });
  });

  it("rejects loose or unknown query flags", () => {
    expect(databaseListQuerySchema.safeParse({ includeTemplates: "1" }).success).toBe(false);
    expect(schemaListQuerySchema.safeParse({ includeSystem: "yes" }).success).toBe(false);
    expect(schemaListQuerySchema.safeParse({ unknown: "true" }).success).toBe(false);
  });

  it("accepts PostgreSQL identifiers without trimming their contents", () => {
    expect(databaseNameSchema.parse("reporting db")).toBe("reporting db");
    expect(schemaNameSchema.parse("Sales Data")).toBe("Sales Data");
    expect(relationNameSchema.parse("MixedCase_Table")).toBe("MixedCase_Table");
  });

  it("rejects empty, oversized, and NUL-containing identifiers", () => {
    expect(databaseNameSchema.safeParse("").success).toBe(false);
    expect(schemaNameSchema.safeParse("a\0b").success).toBe(false);
    expect(relationNameSchema.safeParse("x".repeat(513)).success).toBe(false);
  });

  it("validates a complete relation structure", () => {
    expect(relationStructureSchema.parse(structure)).toMatchObject({
      name: "orders",
      kind: "table",
      primaryKey: { columns: ["id"] },
    });
  });

  it("rejects invalid relation structures and ambiguous index keys", () => {
    expect(relationStructureSchema.safeParse({ ...structure, kind: "sequence" }).success).toBe(
      false,
    );
    expect(
      indexKeyColumnSchema.safeParse({ name: null, expression: null, ordinalPosition: 1 }).success,
    ).toBe(false);
    expect(
      indexKeyColumnSchema.safeParse({ name: "id", expression: "id", ordinalPosition: 1 }).success,
    ).toBe(false);
  });

  it("validates database metadata including nullable sizes", () => {
    const database = {
      name: "app",
      owner: "postgres",
      encoding: "UTF8",
      collation: "en_US.UTF-8",
      sizeBytes: null,
      allowConnections: true,
      isTemplate: false,
      isSystem: false,
      canConnect: true,
    };

    expect(databaseInfoSchema.parse(database)).toEqual(database);
    expect(databaseInfoSchema.safeParse({ ...database, sizeBytes: -1 }).success).toBe(false);
  });
});
