import type {
  SavedVisualQuery,
  SavedVisualQueryCreateInput,
  SavedVisualQueryDeleteResponse,
  SavedVisualQueryUpdateInput,
  VisualAggregate,
  VisualColumnRef,
  VisualFilterCondition,
  VisualFilterGroup,
  VisualFilterNode,
  VisualHavingCondition,
  VisualJoin,
  VisualJoinCondition,
  VisualQueryDefinition,
  VisualQueryExecuteRequest,
  VisualQueryExecuteResponse,
  VisualQueryPreviewResponse,
  VisualSelectItem,
  VisualSortItem,
  VisualSource,
} from "@rowscope/shared-types";
import {
  VISUAL_AGGREGATE_FUNCTIONS,
  VISUAL_COMBINATORS,
  VISUAL_FILTER_OPERATORS,
  VISUAL_JOIN_OPERATORS,
  VISUAL_JOIN_TYPES,
  VISUAL_NULLS_ORDERS,
  VISUAL_SORT_DIRECTIONS,
} from "@rowscope/shared-types";
import { z } from "zod";

import { databaseNameSchema } from "./explorer.js";
import { sqlExecutionResponseSchema } from "./query.js";

const MAX_IDENTIFIER_LENGTH = 512;
export const MAX_VISUAL_SOURCES = 12;
export const MAX_VISUAL_SELECT_COLUMNS = 200;
export const MAX_VISUAL_JOINS = MAX_VISUAL_SOURCES - 1;
export const MAX_VISUAL_FILTER_DEPTH = 4;
export const MAX_VISUAL_FILTER_NODES = 60;
export const MAX_VISUAL_GROUP_BY = 50;
export const MAX_VISUAL_HAVING = 20;
export const MAX_VISUAL_ORDER_BY = 20;
export const MAX_VISUAL_ALIAS_LENGTH = 63;
export const MAX_VISUAL_QUERY_NAME_LENGTH = 100;
export const MAX_VISUAL_LIMIT = 10_000;
export const MAX_VISUAL_OFFSET = 10_000_000;
export const MAX_VISUAL_IN_VALUES = 100;
export const MAX_VISUAL_JOIN_CONDITIONS = 8;

function identifierSchema(label: string) {
  return z
    .string()
    .min(1, `${label} is required.`)
    .max(MAX_IDENTIFIER_LENGTH, `${label} is too long.`)
    .refine((value) => !value.includes("\0"), `${label} must not contain NUL characters.`);
}

export const visualIdentifierSchema = identifierSchema("Identifier");

const visualAliasSchema = z
  .string()
  .trim()
  .min(1, "An alias cannot be empty.")
  .max(MAX_VISUAL_ALIAS_LENGTH, `An alias must be ${MAX_VISUAL_ALIAS_LENGTH} characters or fewer.`)
  .refine((value) => !value.includes("\0"), "An alias must not contain NUL characters.");

const visualScalarSchema = z.union([z.string().max(4000), z.number(), z.boolean()]);

export const visualCanvasPositionSchema = z.strictObject({
  x: z.number().int().min(-100_000).max(100_000),
  y: z.number().int().min(-100_000).max(100_000),
});

export const visualSourceSchema = z.strictObject({
  id: z.uuid("Invalid source ID."),
  schema: identifierSchema("Schema name"),
  relation: identifierSchema("Relation name"),
  alias: visualAliasSchema.nullable(),
  position: visualCanvasPositionSchema,
}) satisfies z.ZodType<VisualSource>;

export const visualColumnRefSchema = z.strictObject({
  sourceId: z.uuid("Invalid column source."),
  column: identifierSchema("Column name"),
}) satisfies z.ZodType<VisualColumnRef>;

export const visualAggregateSchema = z
  .strictObject({
    function: z.enum(VISUAL_AGGREGATE_FUNCTIONS),
    sourceId: z.uuid().nullable(),
    column: identifierSchema("Column name").nullable(),
  })
  .superRefine((aggregate, context) => {
    if (aggregate.function === "count") {
      if ((aggregate.sourceId === null) !== (aggregate.column === null)) {
        context.addIssue({
          code: "custom",
          message: "COUNT uses both a source and a column, or neither for COUNT(*).",
        });
      }

      return;
    }

    if (aggregate.sourceId === null || aggregate.column === null) {
      context.addIssue({
        code: "custom",
        message: `${aggregate.function.toUpperCase()} needs a source and a column.`,
      });
    }
  }) satisfies z.ZodType<VisualAggregate>;

export const visualSelectItemSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("column"),
    id: z.uuid("Invalid selection ID."),
    column: visualColumnRefSchema,
    alias: visualAliasSchema.nullable(),
  }),
  z.strictObject({
    kind: z.literal("aggregate"),
    id: z.uuid("Invalid selection ID."),
    aggregate: visualAggregateSchema,
    alias: visualAliasSchema.nullable(),
  }),
]) satisfies z.ZodType<VisualSelectItem>;

export const visualJoinConditionSchema = z.strictObject({
  id: z.uuid("Invalid join condition ID."),
  left: visualColumnRefSchema,
  right: visualColumnRefSchema,
  operator: z.enum(VISUAL_JOIN_OPERATORS),
}) satisfies z.ZodType<VisualJoinCondition>;

export const visualJoinSchema = z
  .strictObject({
    id: z.uuid("Invalid join ID."),
    type: z.enum(VISUAL_JOIN_TYPES),
    leftSourceId: z.uuid("Invalid join source."),
    rightSourceId: z.uuid("Invalid join source."),
    conditions: z.array(visualJoinConditionSchema).max(MAX_VISUAL_JOIN_CONDITIONS),
  })
  .superRefine((join, context) => {
    if (join.leftSourceId === join.rightSourceId) {
      context.addIssue({
        code: "custom",
        message: "A join must connect two different tables.",
        path: ["rightSourceId"],
      });
    }

    if (join.type === "cross") {
      if (join.conditions.length > 0) {
        context.addIssue({
          code: "custom",
          message: "A CROSS JOIN cannot have join conditions.",
          path: ["conditions"],
        });
      }

      return;
    }

    if (join.conditions.length === 0) {
      context.addIssue({
        code: "custom",
        message: "This join needs at least one condition.",
        path: ["conditions"],
      });
    }

    join.conditions.forEach((condition, index) => {
      if (condition.left.sourceId !== join.leftSourceId) {
        context.addIssue({
          code: "custom",
          message: "The left join column must belong to the left table.",
          path: ["conditions", index, "left"],
        });
      }

      if (condition.right.sourceId !== join.rightSourceId) {
        context.addIssue({
          code: "custom",
          message: "The right join column must belong to the right table.",
          path: ["conditions", index, "right"],
        });
      }
    });
  }) satisfies z.ZodType<VisualJoin>;

function validateConditionValues(
  condition: {
    operator: VisualFilterCondition["operator"];
    value: VisualFilterCondition["value"];
    values: VisualFilterCondition["values"];
    upperValue: VisualFilterCondition["upperValue"];
  },
  context: z.RefinementCtx,
): void {
  const { operator } = condition;

  if (operator === "is_null" || operator === "is_not_null") {
    return;
  }

  if (operator === "in" || operator === "not_in") {
    if (condition.values.length === 0) {
      context.addIssue({
        code: "custom",
        message: "Add at least one value for IN.",
        path: ["values"],
      });
    }

    return;
  }

  if (operator === "between") {
    if (condition.value === null) {
      context.addIssue({
        code: "custom",
        message: "BETWEEN needs a lower value.",
        path: ["value"],
      });
    }

    if (condition.upperValue === null) {
      context.addIssue({
        code: "custom",
        message: "BETWEEN needs an upper value.",
        path: ["upperValue"],
      });
    }

    return;
  }

  if (condition.value === null) {
    context.addIssue({ code: "custom", message: "This filter needs a value.", path: ["value"] });

    return;
  }

  if ((operator === "like" || operator === "ilike") && typeof condition.value !== "string") {
    context.addIssue({
      code: "custom",
      message: "LIKE and ILIKE need a text pattern.",
      path: ["value"],
    });
  }
}

export const visualFilterConditionSchema = z
  .strictObject({
    kind: z.literal("condition"),
    id: z.uuid("Invalid filter ID."),
    column: visualColumnRefSchema,
    operator: z.enum(VISUAL_FILTER_OPERATORS),
    value: visualScalarSchema.nullable(),
    values: z.array(visualScalarSchema).max(MAX_VISUAL_IN_VALUES),
    upperValue: visualScalarSchema.nullable(),
  })
  .superRefine(validateConditionValues) satisfies z.ZodType<VisualFilterCondition>;

export const visualFilterNodeSchema: z.ZodType<VisualFilterNode> = z.lazy(() =>
  z.union([visualFilterConditionSchema, visualFilterGroupSchema]),
);

export const visualFilterGroupSchema: z.ZodType<VisualFilterGroup> = z.strictObject({
  kind: z.literal("group"),
  id: z.uuid("Invalid filter group ID."),
  combinator: z.enum(VISUAL_COMBINATORS),
  children: z.array(visualFilterNodeSchema).max(MAX_VISUAL_FILTER_NODES),
}) satisfies z.ZodType<VisualFilterGroup>;

export const visualHavingConditionSchema = z
  .strictObject({
    id: z.uuid("Invalid HAVING ID."),
    aggregate: visualAggregateSchema,
    operator: z.enum(VISUAL_FILTER_OPERATORS),
    value: visualScalarSchema.nullable(),
    values: z.array(visualScalarSchema).max(MAX_VISUAL_IN_VALUES),
    upperValue: visualScalarSchema.nullable(),
  })
  .superRefine(validateConditionValues) satisfies z.ZodType<VisualHavingCondition>;

export const visualSortItemSchema = z
  .strictObject({
    id: z.uuid("Invalid sort ID."),
    kind: z.enum(["column", "aggregate"]),
    column: visualColumnRefSchema.nullable(),
    aggregate: visualAggregateSchema.nullable(),
    direction: z.enum(VISUAL_SORT_DIRECTIONS),
    nulls: z.enum(VISUAL_NULLS_ORDERS),
  })
  .superRefine((sort, context) => {
    if (sort.kind === "column" && (sort.column === null || sort.aggregate !== null)) {
      context.addIssue({
        code: "custom",
        message: "A column sort needs one column and no aggregate.",
        path: ["column"],
      });
    }

    if (sort.kind === "aggregate" && (sort.aggregate === null || sort.column !== null)) {
      context.addIssue({
        code: "custom",
        message: "An aggregate sort needs one aggregate and no column.",
        path: ["aggregate"],
      });
    }
  }) satisfies z.ZodType<VisualSortItem>;

function countFilterNodes(node: VisualFilterNode): number {
  if (node.kind === "condition") {
    return 1;
  }

  return 1 + node.children.reduce((total, child) => total + countFilterNodes(child), 0);
}

function filterDepth(node: VisualFilterNode): number {
  if (node.kind === "condition") {
    return 1;
  }

  return 1 + Math.max(0, ...node.children.map((child) => filterDepth(child)));
}

function* walkFilter(node: VisualFilterNode): Generator<VisualFilterNode> {
  yield node;

  if (node.kind === "group") {
    for (const child of node.children) {
      yield* walkFilter(child);
    }
  }
}

function effectiveAlias(source: VisualSource): string {
  return source.alias ?? source.relation;
}

export const visualQueryDefinitionSchema = z
  .strictObject({
    version: z.literal(1),
    sources: z.array(visualSourceSchema).min(1).max(MAX_VISUAL_SOURCES),
    select: z.array(visualSelectItemSchema).min(1).max(MAX_VISUAL_SELECT_COLUMNS),
    joins: z.array(visualJoinSchema).max(MAX_VISUAL_JOINS),
    where: visualFilterGroupSchema,
    groupBy: z.array(visualColumnRefSchema).max(MAX_VISUAL_GROUP_BY),
    having: z.array(visualHavingConditionSchema).max(MAX_VISUAL_HAVING),
    orderBy: z.array(visualSortItemSchema).max(MAX_VISUAL_ORDER_BY),
    limit: z.number().int().min(1).max(MAX_VISUAL_LIMIT).nullable(),
    offset: z.number().int().min(0).max(MAX_VISUAL_OFFSET).nullable(),
  })
  .superRefine((definition, context) => {
    const sourceIds = new Set<string>();
    const sourceRelations = new Set<string>();
    const aliasNames = new Set<string>();

    definition.sources.forEach((source, index) => {
      if (sourceIds.has(source.id)) {
        context.addIssue({
          code: "custom",
          message: "Each table on the canvas needs a unique ID.",
          path: ["sources", index, "id"],
        });
      }

      sourceIds.add(source.id);

      const relationKey = `${source.schema}\u0000${source.relation}`;

      if (sourceRelations.has(relationKey)) {
        context.addIssue({
          code: "custom",
          message: "A table can be added only once.",
          path: ["sources", index],
        });
      }

      sourceRelations.add(relationKey);

      const alias = effectiveAlias(source);

      if (aliasNames.has(alias)) {
        context.addIssue({
          code: "custom",
          message: `The table alias "${alias}" is used twice. Give one table a different alias.`,
          path: ["sources", index, "alias"],
        });
      }

      aliasNames.add(alias);
    });

    const columnRefIssue = (ref: VisualColumnRef, path: (string | number)[], label: string) => {
      if (!sourceIds.has(ref.sourceId)) {
        context.addIssue({
          code: "custom",
          message: `${label} refers to a table that is not on the canvas.`,
          path,
        });
      }
    };

    definition.select.forEach((item, index) => {
      if (item.kind === "column") {
        columnRefIssue(item.column, ["select", index, "column"], "This selection");
      } else if (item.aggregate.sourceId !== null) {
        columnRefIssue(
          { sourceId: item.aggregate.sourceId, column: item.aggregate.column ?? "" },
          ["select", index, "aggregate"],
          "This aggregate",
        );
      }
    });

    const aliases = new Map<string, number>();

    definition.select.forEach((item, index) => {
      if (item.alias === null) {
        return;
      }

      const used = aliases.get(item.alias);

      if (used !== undefined) {
        context.addIssue({
          code: "custom",
          message: `The output alias "${item.alias}" is used twice.`,
          path: ["select", index, "alias"],
        });
      }

      aliases.set(item.alias, index);
    });

    const joined = new Set<string>([definition.sources[0]?.id ?? ""]);

    definition.joins.forEach((join, index) => {
      if (!sourceIds.has(join.leftSourceId) || !sourceIds.has(join.rightSourceId)) {
        context.addIssue({
          code: "custom",
          message: "This join refers to a table that is not on the canvas.",
          path: ["joins", index],
        });

        return;
      }

      if (joined.has(join.rightSourceId)) {
        context.addIssue({
          code: "custom",
          message: "This table is already joined. Each table can appear in one join only.",
          path: ["joins", index, "rightSourceId"],
        });
      }

      if (!joined.has(join.leftSourceId)) {
        context.addIssue({
          code: "custom",
          message: "Join tables in order: join the new table to one that is already in the query.",
          path: ["joins", index, "leftSourceId"],
        });
      }

      joined.add(join.rightSourceId);
    });

    for (const source of definition.sources) {
      if (!joined.has(source.id)) {
        context.addIssue({
          code: "custom",
          message: `Table "${source.relation}" is not joined to the query.`,
          path: ["joins"],
        });
      }
    }

    for (const node of walkFilter(definition.where)) {
      if (node.kind === "condition") {
        columnRefIssue(node.column, ["where"], "This filter");
      }
    }

    if (countFilterNodes(definition.where) > MAX_VISUAL_FILTER_NODES) {
      context.addIssue({
        code: "custom",
        message: `Use at most ${MAX_VISUAL_FILTER_NODES} filter conditions and groups.`,
        path: ["where"],
      });
    }

    if (filterDepth(definition.where) > MAX_VISUAL_FILTER_DEPTH) {
      context.addIssue({
        code: "custom",
        message: `Nest filter groups at most ${MAX_VISUAL_FILTER_DEPTH} levels deep.`,
        path: ["where"],
      });
    }

    definition.groupBy.forEach((ref, index) => {
      columnRefIssue(ref, ["groupBy", index], "This grouping");
    });

    const groupKeys = new Set<string>();

    definition.groupBy.forEach((ref, index) => {
      const key = `${ref.sourceId}\u0000${ref.column}`;

      if (groupKeys.has(key)) {
        context.addIssue({
          code: "custom",
          message: "A column can be grouped only once.",
          path: ["groupBy", index],
        });
      }

      groupKeys.add(key);
    });

    definition.having.forEach((condition, index) => {
      if (condition.aggregate.sourceId !== null) {
        columnRefIssue(
          {
            sourceId: condition.aggregate.sourceId,
            column: condition.aggregate.column ?? "",
          },
          ["having", index, "aggregate"],
          "This HAVING condition",
        );
      }
    });

    definition.orderBy.forEach((sort, index) => {
      if (sort.kind === "column" && sort.column) {
        columnRefIssue(sort.column, ["orderBy", index, "column"], "This sort");
      }

      if (sort.kind === "aggregate" && sort.aggregate?.sourceId) {
        columnRefIssue(
          {
            sourceId: sort.aggregate.sourceId,
            column: sort.aggregate.column ?? "",
          },
          ["orderBy", index, "aggregate"],
          "This sort",
        );
      }
    });
  }) satisfies z.ZodType<VisualQueryDefinition>;

export const visualQueryExecuteRequestSchema = z.strictObject({
  executionId: z.uuid("Invalid execution ID."),
  query: visualQueryDefinitionSchema,
}) satisfies z.ZodType<VisualQueryExecuteRequest>;

export const visualQueryPreviewResponseSchema = z.strictObject({
  sql: z.string().min(1),
  parameters: z.array(visualScalarSchema),
}) satisfies z.ZodType<VisualQueryPreviewResponse>;

export const visualQueryExecuteResponseSchema = z.strictObject({
  sql: z.string().min(1),
  parameters: z.array(visualScalarSchema),
  execution: sqlExecutionResponseSchema,
}) satisfies z.ZodType<VisualQueryExecuteResponse>;

const savedQueryNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a query name.")
  .max(
    MAX_VISUAL_QUERY_NAME_LENGTH,
    `A query name must be ${MAX_VISUAL_QUERY_NAME_LENGTH} characters or fewer.`,
  );

export const savedVisualQueryCreateSchema = z.strictObject({
  name: savedQueryNameSchema,
  database: databaseNameSchema,
  definition: visualQueryDefinitionSchema,
}) satisfies z.ZodType<SavedVisualQueryCreateInput>;

export const savedVisualQueryUpdateSchema = z.strictObject({
  name: savedQueryNameSchema,
  definition: visualQueryDefinitionSchema,
}) satisfies z.ZodType<SavedVisualQueryUpdateInput>;

export const savedVisualQuerySchema = z.strictObject({
  id: z.uuid(),
  connectionId: z.uuid(),
  database: z.string().min(1),
  name: z.string().min(1),
  definition: visualQueryDefinitionSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
}) satisfies z.ZodType<SavedVisualQuery>;

export const savedVisualQueryListSchema = z.array(savedVisualQuerySchema);

export const savedVisualQueryListQuerySchema = z.strictObject({
  database: databaseNameSchema.optional(),
});

export type SavedVisualQueryListQuery = z.infer<typeof savedVisualQueryListQuerySchema>;

export const savedVisualQueryParamsSchema = z.strictObject({
  queryId: z.uuid("Invalid saved query ID."),
});

export const savedVisualQueryDeleteResponseSchema = z.strictObject({
  deleted: z.literal(true),
}) satisfies z.ZodType<SavedVisualQueryDeleteResponse>;
