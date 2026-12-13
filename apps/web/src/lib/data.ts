import type {
  DataFilter,
  DataFilterOperator,
  DataSort,
  RelationColumn,
} from "@rowscope/shared-types";
import { columnCategory } from "@rowscope/shared-types";
import { useEffect, useState } from "react";

import { explorerKeys } from "./explorer";
import type { RowsRequest } from "./data-api";

/**
 * Row query keys live under the same connection prefix as explorer metadata,
 * so disconnecting or editing a connection clears both with one call.
 */
export const dataKeys = {
  relation: (connectionId: string, database: string, schema: string, relation: string) =>
    [...explorerKeys.all(connectionId), "rows", database, schema, relation] as const,
  rows: (
    connectionId: string,
    database: string,
    schema: string,
    relation: string,
    request: RowsRequest,
  ) => [...dataKeys.relation(connectionId, database, schema, relation), request] as const,
};

export const FILTER_OPERATOR_LABELS: Record<DataFilterOperator, string> = {
  eq: "Equals",
  neq: "Not equals",
  lt: "Less than",
  lte: "Less than or equal",
  gt: "Greater than",
  gte: "Greater than or equal",
  is_null: "Is null",
  is_not_null: "Is not null",
  contains: "Contains",
  not_contains: "Does not contain",
  starts_with: "Starts with",
  ends_with: "Ends with",
  is_empty: "Is empty",
  is_not_empty: "Is not empty",
  in: "In list",
  not_in: "Not in list",
  json_contains: "JSON contains",
  array_contains: "Array contains",
};

/** Operators that need no value input. */
export const VALUELESS_OPERATORS: DataFilterOperator[] = [
  "is_null",
  "is_not_null",
  "is_empty",
  "is_not_empty",
];

export const LIST_OPERATORS: DataFilterOperator[] = ["in", "not_in", "array_contains"];

export function toggleSort(current: DataSort[], column: string, additive: boolean): DataSort[] {
  const existing = current.find((sort) => sort.column === column);

  if (!existing) {
    if (!additive) {
      return [{ column, direction: "asc" }];
    }

    return current.length >= 3 ? current : [...current, { column, direction: "asc" }];
  }

  if (existing.direction === "asc") {
    return current.map((sort) =>
      sort.column === column ? { column, direction: "desc" as const } : sort,
    );
  }

  return current.filter((sort) => sort.column !== column);
}

export interface FilterDraft {
  column: string;
  operator: DataFilterOperator;
  value: string;
}

export function defaultOperatorFor(column: RelationColumn): DataFilterOperator {
  const category = columnCategory(column);

  return category === "json" ? "json_contains" : category === "array" ? "array_contains" : "eq";
}

/** Convert visual filter drafts into the structured API contract. */
export function draftsToFilters(drafts: FilterDraft[]): DataFilter[] {
  return drafts.map((draft) => {
    if (VALUELESS_OPERATORS.includes(draft.operator)) {
      return { column: draft.column, operator: draft.operator };
    }

    if (LIST_OPERATORS.includes(draft.operator)) {
      return {
        column: draft.column,
        operator: draft.operator,
        value: draft.value
          .split(",")
          .map((entry) => entry.trim())
          .filter((entry) => entry.length > 0),
      };
    }

    if (draft.operator === "json_contains") {
      return { column: draft.column, operator: draft.operator, value: draft.value.trim() };
    }

    return { column: draft.column, operator: draft.operator, value: draft.value };
  });
}

/** Client-side guard so obvious mistakes do not reach the API. */
export function validateDrafts(drafts: FilterDraft[]): string | null {
  for (const draft of drafts) {
    if (VALUELESS_OPERATORS.includes(draft.operator)) {
      continue;
    }

    if (LIST_OPERATORS.includes(draft.operator)) {
      const entries = draft.value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);

      if (entries.length === 0) {
        return `Add at least one value for "${FILTER_OPERATOR_LABELS[draft.operator]}".`;
      }

      continue;
    }

    if (draft.value.length === 0) {
      return `Enter a value for "${FILTER_OPERATOR_LABELS[draft.operator]}".`;
    }

    if (draft.operator === "json_contains") {
      try {
        JSON.parse(draft.value);
      } catch {
        return "The JSON value is not valid JSON.";
      }
    }
  }

  return null;
}

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);

    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
