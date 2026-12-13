"use client";

import type {
  DataFilter,
  DataFilterMode,
  DataFilterOperator,
  RelationColumn,
} from "@rowscope/shared-types";
import { columnCategory, filterOperatorsFor } from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { Input } from "@rowscope/ui/components/input";
import { Select } from "@rowscope/ui/components/select";
import { Plus, Trash2, X } from "lucide-react";
import { useState } from "react";

import {
  defaultOperatorFor,
  draftsToFilters,
  FILTER_OPERATOR_LABELS,
  LIST_OPERATORS,
  VALUELESS_OPERATORS,
  validateDrafts,
  type FilterDraft,
} from "@/lib/data";

function draftFromFilter(filters: DataFilter[]): FilterDraft[] {
  return filters.map((filter) => ({
    column: filter.column,
    operator: filter.operator,
    value: Array.isArray(filter.value)
      ? filter.value.join(", ")
      : filter.value === undefined
        ? ""
        : String(filter.value),
  }));
}

function valuePlaceholder(
  column: RelationColumn | undefined,
  operator: DataFilterOperator,
): string {
  if (!column) {
    return "";
  }

  if (LIST_OPERATORS.includes(operator)) {
    return "One or more values, separated by commas";
  }

  if (operator === "json_contains") {
    return '{"key": "value"}';
  }

  switch (columnCategory(column)) {
    case "boolean":
      return "true or false";
    case "date":
      return "YYYY-MM-DD";
    case "timestamp":
    case "timestamptz":
      return "2026-01-31 14:30:00";
    case "number":
    case "bigint":
    case "numeric":
      return "Numeric value";
    default:
      return "Value";
  }
}

export function FilterPanel({
  columns,
  filters,
  match,
  onApply,
  onClose,
}: {
  columns: RelationColumn[];
  filters: DataFilter[];
  match: DataFilterMode;
  onApply: (filters: DataFilter[], match: DataFilterMode) => void;
  onClose: () => void;
}) {
  const [drafts, setDrafts] = useState<FilterDraft[]>(() => draftFromFilter(filters));
  const [mode, setMode] = useState<DataFilterMode>(match);
  const [error, setError] = useState<string | null>(null);
  const firstColumn = columns[0];

  const updateDraft = (index: number, patch: Partial<FilterDraft>) => {
    setDrafts((current) =>
      current.map((draft, position) => (position === index ? { ...draft, ...patch } : draft)),
    );
    setError(null);
  };

  const addDraft = () => {
    if (!firstColumn) {
      return;
    }

    setDrafts((current) => [
      ...current,
      {
        column: firstColumn.name,
        operator: defaultOperatorFor(firstColumn),
        value: "",
      },
    ]);
  };

  const apply = () => {
    const problem = validateDrafts(drafts);

    if (problem) {
      setError(problem);

      return;
    }

    onApply(draftsToFilters(drafts), mode);
  };

  const clearAll = () => {
    setDrafts([]);
    setError(null);
    onApply([], mode);
  };

  return (
    <div className="bg-card flex flex-col gap-2 rounded-md border p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
          Filters
        </span>
        <div className="flex items-center gap-2">
          <label className="text-muted-foreground flex items-center gap-1 text-xs">
            Match
            <Select
              value={mode}
              onChange={(event) => setMode(event.target.value as DataFilterMode)}
              className="h-6 w-[7.5rem] text-xs"
              aria-label="Filter combination"
            >
              <option value="all">All (AND)</option>
              <option value="any">Any (OR)</option>
            </Select>
          </label>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Close filters"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>

      {drafts.length === 0 ? (
        <p className="text-muted-foreground px-1 py-1 text-[11px]">
          No filters. Add one to narrow the records.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {drafts.map((draft, index) => {
            const column = columns.find((entry) => entry.name === draft.column);
            const operators = column ? filterOperatorsFor(columnCategory(column)) : [];
            const needsValue = !VALUELESS_OPERATORS.includes(draft.operator);
            const isBoolean = column ? columnCategory(column) === "boolean" : false;
            const isDate = column ? columnCategory(column) === "date" : false;

            return (
              <div key={index} className="flex flex-wrap items-center gap-1.5">
                <Select
                  aria-label={`Filter ${index + 1} column`}
                  value={draft.column}
                  className="h-7 w-40 text-xs"
                  onChange={(event) => {
                    const nextColumn = columns.find((entry) => entry.name === event.target.value);

                    updateDraft(index, {
                      column: event.target.value,
                      operator: nextColumn ? defaultOperatorFor(nextColumn) : "eq",
                      value: "",
                    });
                  }}
                >
                  {columns.map((entry) => (
                    <option key={entry.name} value={entry.name}>
                      {entry.name}
                    </option>
                  ))}
                </Select>

                <Select
                  aria-label={`Filter ${index + 1} operator`}
                  value={draft.operator}
                  className="h-7 w-40 text-xs"
                  onChange={(event) =>
                    updateDraft(index, {
                      operator: event.target.value as DataFilterOperator,
                      value: "",
                    })
                  }
                >
                  {operators.map((operator) => (
                    <option key={operator} value={operator}>
                      {FILTER_OPERATOR_LABELS[operator]}
                    </option>
                  ))}
                </Select>

                {!needsValue ? (
                  <span className="text-muted-foreground w-44 text-[11px]">No value needed</span>
                ) : isBoolean ? (
                  <Select
                    aria-label={`Filter ${index + 1} value`}
                    value={draft.value || "true"}
                    className="h-7 w-44 text-xs"
                    onChange={(event) => updateDraft(index, { value: event.target.value })}
                  >
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </Select>
                ) : (
                  <Input
                    aria-label={`Filter ${index + 1} value`}
                    value={draft.value}
                    type={isDate ? "date" : "text"}
                    inputMode={
                      column && ["number", "bigint", "numeric"].includes(columnCategory(column))
                        ? "decimal"
                        : undefined
                    }
                    placeholder={valuePlaceholder(column, draft.operator)}
                    className="h-7 w-56 text-xs"
                    onChange={(event) => updateDraft(index, { value: event.target.value })}
                  />
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive size-6"
                  aria-label={`Remove filter ${index + 1}`}
                  onClick={() =>
                    setDrafts((current) => current.filter((_, position) => position !== index))
                  }
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {error ? (
        <p role="alert" className="text-destructive text-[11px]">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={addDraft}
          disabled={!firstColumn}
        >
          <Plus aria-hidden="true" />
          Add filter
        </Button>
        <Button type="button" size="sm" onClick={apply}>
          Apply filters
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={clearAll}
          disabled={drafts.length === 0 && filters.length === 0}
        >
          Clear all
        </Button>
      </div>
    </div>
  );
}
