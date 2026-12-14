"use client";

import type {
  RelationStructure,
  VisualFilterOperator,
  VisualQueryDefinition,
  VisualScalar,
} from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { Select } from "@rowscope/ui/components/select";
import { Plus, Trash2 } from "lucide-react";

import {
  AGGREGATE_LABELS,
  FILTER_OPERATOR_LABELS,
  addHaving,
  aggregateText,
  removeHaving,
  sourceLabel,
  toggleGroupBy,
  updateHaving,
} from "@/lib/builder";

import { BuilderValueEditor } from "./builder-value-editor";

const OPERATORS = Object.keys(FILTER_OPERATOR_LABELS) as VisualFilterOperator[];

export function BuilderGroupPanel({
  definition,
  update,
}: {
  definition: VisualQueryDefinition;
  structures: Record<string, RelationStructure | undefined>;
  update: (change: (definition: VisualQueryDefinition) => VisualQueryDefinition) => void;
}) {
  const groupedColumns = definition.select.filter((item) => item.kind === "column");
  const aggregates = definition.select.filter((item) => item.kind === "aggregate");
  const groupedKeys = new Set(
    definition.groupBy.map((reference) => `${reference.sourceId}\u0000${reference.column}`),
  );

  return (
    <div className="flex flex-col gap-3 p-2.5">
      <section aria-label="Group by">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold tracking-wide uppercase">GROUP BY</h3>
          {definition.groupBy.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-5 px-1 text-[10px]"
              aria-label="Clear grouping"
              onClick={() =>
                update((current) => ({
                  ...current,
                  groupBy: [],
                  having: [],
                }))
              }
            >
              Clear
            </Button>
          ) : null}
        </div>
        {groupedColumns.length === 0 ? (
          <p className="text-muted-foreground mt-1 text-[11px]">
            Select plain columns first. Aggregates cannot be grouped.
          </p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1">
            {groupedColumns.map((item) =>
              item.kind === "column" ? (
                <li key={item.id}>
                  <label className="flex items-center gap-1.5 text-[11px]">
                    <input
                      type="checkbox"
                      aria-label={`Group by ${sourceLabel(definition, item.column.sourceId)}.${item.column.column}`}
                      checked={groupedKeys.has(
                        `${item.column.sourceId}\u0000${item.column.column}`,
                      )}
                      onChange={() => update((current) => toggleGroupBy(current, item.column))}
                      className="accent-primary size-3 shrink-0"
                    />
                    <span className="min-w-0 flex-1 truncate font-mono">
                      {sourceLabel(definition, item.column.sourceId)}.{item.column.column}
                    </span>
                  </label>
                </li>
              ) : null,
            )}
          </ul>
        )}
      </section>

      <section aria-label="Having" className="border-t pt-2">
        <h3 className="text-[11px] font-semibold tracking-wide uppercase">HAVING</h3>
        {aggregates.length === 0 ? (
          <p className="text-muted-foreground mt-1 text-[11px]">
            Add an aggregate in the Select panel to filter grouped rows.
          </p>
        ) : (
          <>
            {definition.having.length === 0 ? (
              <p className="text-muted-foreground mt-1 text-[11px]">No aggregate filters yet.</p>
            ) : (
              <ul className="mt-1 flex flex-col gap-1.5">
                {definition.having.map((condition, index) => (
                  <li key={condition.id} className="border-border rounded-md border p-1.5">
                    <div className="flex items-center gap-1">
                      <span className="min-w-0 flex-1 truncate font-mono text-[10px]">
                        {aggregateText(condition.aggregate)}
                      </span>
                      <Select
                        aria-label={`HAVING ${index + 1} operator`}
                        value={condition.operator}
                        className="h-6 w-24 text-[10px]"
                        onChange={(event) =>
                          update((current) =>
                            updateHaving(current, condition.id, {
                              operator: event.target.value as VisualFilterOperator,
                              values: [],
                              upperValue: null,
                            }),
                          )
                        }
                      >
                        {OPERATORS.map((operator) => (
                          <option key={operator} value={operator}>
                            {FILTER_OPERATOR_LABELS[operator]}
                          </option>
                        ))}
                      </Select>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive size-5 shrink-0"
                        aria-label={`Remove HAVING condition ${index + 1}`}
                        onClick={() => update((current) => removeHaving(current, condition.id))}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                    <div className="mt-1 flex min-w-0 items-center">
                      <BuilderValueEditor
                        operator={condition.operator}
                        value={condition.value}
                        values={condition.values}
                        upperValue={condition.upperValue}
                        labelPrefix={`HAVING ${index + 1}`}
                        onChange={(patch: {
                          value?: VisualScalar | null;
                          values?: VisualScalar[];
                          upperValue?: VisualScalar | null;
                        }) => update((current) => updateHaving(current, condition.id, patch))}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-1 h-6 text-[10px]"
              aria-label="Add HAVING condition"
              onClick={() => update((current) => addHaving(current, aggregates[0]!.aggregate))}
            >
              <Plus aria-hidden="true" />
              HAVING
            </Button>
          </>
        )}
      </section>

      <p className="text-muted-foreground border-t pt-2 text-[10px] leading-relaxed">
        PostgreSQL requires every plain selected column in GROUP BY, unless the grouping includes a
        primary key that determines it.
      </p>

      <p className="text-muted-foreground text-[10px]">
        Aggregate functions: {AGGREGATE_LABELS.count}, {AGGREGATE_LABELS.sum},{" "}
        {AGGREGATE_LABELS.avg}, {AGGREGATE_LABELS.min}, {AGGREGATE_LABELS.max}.
      </p>
    </div>
  );
}
