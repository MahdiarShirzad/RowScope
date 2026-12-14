import { BadRequestException } from "@nestjs/common";
import type {
  VisualAggregate,
  VisualColumnRef,
  VisualFilterNode,
  VisualQueryDefinition,
  VisualSource,
} from "@rowscope/shared-types";

import type { QueryBuilderSource } from "../explorer/explorer.service.js";

function columnMap(source: QueryBuilderSource): Map<string, string> {
  return new Map(source.columns.map((column) => [column.name, column.dataType]));
}

function walkFilters(node: VisualFilterNode): VisualFilterNode[] {
  if (node.kind === "condition") {
    return [node];
  }

  return [node, ...node.children.flatMap((child) => walkFilters(child))];
}

/**
 * Check every visual reference against live PostgreSQL metadata. Structural
 * validation already ran in the shared Zod schema; this function answers the
 * authorization question: does this table and column exist for this user?
 */
export function validateVisualQueryMetadata(
  definition: VisualQueryDefinition,
  metadata: QueryBuilderSource[],
): void {
  const tables = new Map<string, QueryBuilderSource>();

  for (const source of definition.sources) {
    const table = metadata.find(
      (entry) => entry.schema === source.schema && entry.relation === source.relation,
    );

    if (!table) {
      throw new BadRequestException(
        `Table "${source.schema}.${source.relation}" is not available to the connected user.`,
      );
    }

    tables.set(source.id, table);
  }

  const tableFor = (sourceId: string): QueryBuilderSource => {
    const table = tables.get(sourceId);

    if (!table) {
      throw new BadRequestException("A reference points to a table that is not in the query.");
    }

    return table;
  };

  const checkColumn = (reference: VisualColumnRef, label: string): void => {
    const table = tableFor(reference.sourceId);

    if (!columnMap(table).has(reference.column)) {
      throw new BadRequestException(
        `${label} uses column "${reference.column}", which does not exist on "${table.schema}.${table.relation}".`,
      );
    }
  };

  const checkAggregate = (aggregate: VisualAggregate, label: string): void => {
    if (aggregate.sourceId === null && aggregate.column === null) {
      return;
    }

    if (aggregate.sourceId === null || aggregate.column === null) {
      throw new BadRequestException(`${label} is incomplete.`);
    }

    checkColumn({ sourceId: aggregate.sourceId, column: aggregate.column }, label);
  };

  definition.joins.forEach((join) => {
    const left = definition.sources.find((source) => source.id === join.leftSourceId);
    const right = definition.sources.find((source) => source.id === join.rightSourceId);

    if (!left || !right) {
      throw new BadRequestException("A join refers to a table that is not in the query.");
    }

    join.conditions.forEach((condition) => {
      checkColumn(condition.left, "A join condition");
      checkColumn(condition.right, "A join condition");
    });
  });

  definition.select.forEach((item) => {
    if (item.kind === "column") {
      checkColumn(item.column, "A selected column");
    } else {
      checkAggregate(item.aggregate, "A selected aggregate");
    }
  });

  for (const node of walkFilters(definition.where)) {
    if (node.kind === "condition") {
      checkColumn(node.column, "A filter");
    }
  }

  definition.groupBy.forEach((reference) => checkColumn(reference, "A grouping"));

  definition.having.forEach((condition) =>
    checkAggregate(condition.aggregate, "A HAVING condition"),
  );

  definition.orderBy.forEach((sort) => {
    if (sort.kind === "column" && sort.column) {
      checkColumn(sort.column, "A sort");
    }

    if (sort.kind === "aggregate" && sort.aggregate) {
      checkAggregate(sort.aggregate, "A sort");
    }
  });
}

/** Source metadata for one table, used by tests and diagnostics. */
export function findVisualSource(
  metadata: QueryBuilderSource[],
  source: VisualSource,
): QueryBuilderSource | undefined {
  return metadata.find(
    (entry) => entry.schema === source.schema && entry.relation === source.relation,
  );
}
