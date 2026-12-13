import type { RelationKind, RelationSummary } from "@rowscope/shared-types";

/**
 * Query keys are always scoped by connection so metadata from one connection or
 * database can never be served under another. `explorerKeys.all` is the prefix
 * invalidated on refresh, disconnect, edit, and delete.
 */
export const explorerKeys = {
  all: (connectionId: string) => ["explorer", connectionId] as const,
  databases: (connectionId: string, includeTemplates: boolean) =>
    [...explorerKeys.all(connectionId), "databases", { includeTemplates }] as const,
  schemas: (connectionId: string, database: string, includeSystem: boolean) =>
    [...explorerKeys.all(connectionId), "schemas", database, { includeSystem }] as const,
  relations: (connectionId: string, database: string, schema: string) =>
    [...explorerKeys.all(connectionId), "relations", database, schema] as const,
  structure: (connectionId: string, database: string, schema: string, relation: string) =>
    [...explorerKeys.all(connectionId), "structure", database, schema, relation] as const,
};

export const RELATION_GROUP_ORDER = [
  "table",
  "partitioned_table",
  "view",
  "materialized_view",
  "foreign_table",
] as const;

export interface RelationGroup {
  key: "tables" | "views" | "materialized_views" | "other";
  label: string;
  relations: RelationSummary[];
}

const GROUP_BY_KIND: Record<RelationKind, RelationGroup["key"]> = {
  table: "tables",
  partitioned_table: "tables",
  view: "views",
  materialized_view: "materialized_views",
  foreign_table: "other",
};

const GROUP_LABELS: Record<RelationGroup["key"], string> = {
  tables: "Tables",
  views: "Views",
  materialized_views: "Materialized views",
  other: "Other relations",
};

/** Group relations for navigation. Empty groups are omitted. */
export function groupRelations(relations: RelationSummary[]): RelationGroup[] {
  const groups: Record<RelationGroup["key"], RelationSummary[]> = {
    tables: [],
    views: [],
    materialized_views: [],
    other: [],
  };

  for (const relation of relations) {
    groups[GROUP_BY_KIND[relation.kind]].push(relation);
  }

  return (Object.keys(GROUP_LABELS) as RelationGroup["key"][])
    .map((key) => ({ key, label: GROUP_LABELS[key], relations: groups[key] }))
    .filter((group) => group.relations.length > 0);
}

const KIND_LABELS: Record<RelationKind, string> = {
  table: "Table",
  partitioned_table: "Partitioned table",
  view: "View",
  materialized_view: "Materialized view",
  foreign_table: "Foreign table",
};

export function relationKindLabel(kind: RelationKind): string {
  return KIND_LABELS[kind];
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** Format a PostgreSQL byte size using binary units. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null) {
    return "Unknown";
  }

  if (bytes < 1024) {
    return `${bytes} B`;
  }

  let value = bytes;
  let unit = 0;

  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${value.toFixed(value >= 100 ? 0 : 1)} ${BYTE_UNITS[unit]}`;
}

const integerFormatter = new Intl.NumberFormat("en-US");

/** Format an estimated row count and always mark it as an estimate. */
export function formatEstimatedRows(rows: number | null): string {
  if (rows === null) {
    return "No estimate";
  }

  return `~${integerFormatter.format(rows)}`;
}

export interface Breadcrumb {
  label: string;
  kind: "connection" | "database" | "schema" | "relation";
}

export interface ExplorerSelection {
  database: string | null;
  schema: string | null;
  relation: string | null;
}

export const EMPTY_SELECTION: ExplorerSelection = {
  database: null,
  schema: null,
  relation: null,
};

export function breadcrumbs(
  connectionName: string,
  selection: ExplorerSelection,
): Breadcrumb[] {
  const trail: Breadcrumb[] = [{ label: connectionName, kind: "connection" }];

  if (selection.database) {
    trail.push({ label: selection.database, kind: "database" });
  }

  if (selection.schema) {
    trail.push({ label: selection.schema, kind: "schema" });
  }

  if (selection.relation) {
    trail.push({ label: selection.relation, kind: "relation" });
  }

  return trail;
}
