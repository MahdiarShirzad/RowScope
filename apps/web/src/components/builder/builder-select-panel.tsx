"use client";

import type {
  RelationStructure,
  VisualAggregate,
  VisualAggregateFunction,
  VisualQueryDefinition,
} from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { Input } from "@rowscope/ui/components/input";
import { Select } from "@rowscope/ui/components/select";
import { cn } from "@rowscope/ui/lib/utils";
import { Loader2, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useState } from "react";

import {
  AGGREGATE_LABELS,
  addAggregate,
  aggregateText,
  clearColumns,
  isColumnSelected,
  removeSelectItem,
  selectAllColumns,
  setSelectAlias,
  toggleColumn,
} from "@/lib/builder";

export function BuilderSelectPanel({
  definition,
  structures,
  update,
}: {
  definition: VisualQueryDefinition;
  structures: Record<string, RelationStructure | undefined>;
  update: (change: (definition: VisualQueryDefinition) => VisualQueryDefinition) => void;
}) {
  const [aggregateFunction, setAggregateFunction] = useState<VisualAggregateFunction>("count");
  const [aggregateSource, setAggregateSource] = useState("");
  const [aggregateColumn, setAggregateColumn] = useState("*");

  if (definition.sources.length === 0) {
    return (
      <p className="text-muted-foreground p-3 text-xs leading-relaxed">
        Add a table to the canvas first. Its columns appear here.
      </p>
    );
  }

  const effectiveSource =
    definition.sources.find((source) => source.id === aggregateSource) ?? definition.sources[0];
  const aggregateColumns = effectiveSource ? (structures[effectiveSource.id]?.columns ?? []) : [];
  const effectiveColumn =
    aggregateFunction === "count" && aggregateColumn === "*"
      ? "*"
      : aggregateColumns.some((column) => column.name === aggregateColumn)
        ? aggregateColumn
        : (aggregateColumns[0]?.name ?? "*");
  const aggregateItems = definition.select.filter((item) => item.kind === "aggregate");

  const addAggregateItem = () => {
    if (!effectiveSource) {
      return;
    }

    const aggregate: VisualAggregate =
      aggregateFunction === "count" && effectiveColumn === "*"
        ? { function: "count", sourceId: null, column: null }
        : {
            function: aggregateFunction,
            sourceId: effectiveSource.id,
            column: effectiveColumn,
          };

    if (aggregate.column === "*") {
      return;
    }

    update((current) => addAggregate(current, aggregate));
  };

  return (
    <div className="flex flex-col gap-3 p-2.5">
      {definition.sources.map((source) => {
        const structure = structures[source.id];
        const selectedCount = structure
          ? structure.columns.filter((column) =>
              isColumnSelected(definition, { sourceId: source.id, column: column.name }),
            ).length
          : 0;

        return (
          <section key={source.id} aria-label={`Columns for ${source.relation}`}>
            <div className="flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-xs font-semibold">
                {source.relation}
              </span>
              <span className="text-muted-foreground shrink-0 font-mono text-[9px]">
                {source.schema}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-1">
              <Input
                aria-label={`Alias for ${source.relation}`}
                value={source.alias ?? ""}
                placeholder={source.relation}
                maxLength={63}
                className="h-6 min-w-0 flex-1 font-mono text-[10px]"
                onChange={(event) =>
                  update((current) => ({
                    ...current,
                    sources: current.sources.map((entry) =>
                      entry.id === source.id
                        ? {
                            ...entry,
                            alias: event.target.value.trim().slice(0, 63) || null,
                          }
                        : entry,
                    ),
                  }))
                }
              />
              <span className="text-muted-foreground w-10 shrink-0 text-right text-[9px]">
                {selectedCount}/{structure?.columns.length ?? 0}
              </span>
            </div>

            <div className="mt-1 flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-5 px-1 text-[10px]"
                aria-label={`Select all columns from ${source.relation}`}
                disabled={!structure}
                onClick={() =>
                  update((current) =>
                    selectAllColumns(current, source.id, structure?.columns ?? []),
                  )
                }
              >
                All
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-5 px-1 text-[10px]"
                aria-label={`Clear columns from ${source.relation}`}
                disabled={selectedCount === 0}
                onClick={() => update((current) => clearColumns(current, source.id))}
              >
                None
              </Button>
              {!structure ? (
                <span className="text-muted-foreground ml-auto flex items-center gap-1 text-[9px]">
                  <Loader2 className="size-2.5 animate-spin" aria-hidden="true" />
                  loading
                </span>
              ) : null}
            </div>

            {structure ? (
              <div className="border-border mt-1 flex flex-col rounded-md border">
                {structure.columns.map((column) => {
                  const reference = { sourceId: source.id, column: column.name };
                  const selected = isColumnSelected(definition, reference);
                  const item = definition.select.find(
                    (entry) =>
                      entry.kind === "column" &&
                      entry.column.sourceId === reference.sourceId &&
                      entry.column.column === reference.column,
                  );

                  return (
                    <div
                      key={column.name}
                      className={cn(
                        "border-border flex flex-col gap-1 border-b px-1.5 py-1 last:border-b-0",
                        selected ? "bg-accent/10" : "",
                      )}
                    >
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Select column ${source.relation}.${column.name}`}
                          checked={selected}
                          onChange={() => update((current) => toggleColumn(current, reference))}
                          className="accent-primary size-3 shrink-0"
                        />
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                          {column.name}
                        </span>
                        <span className="text-muted-foreground max-w-24 shrink-0 truncate text-[9px]">
                          {column.dataType}
                        </span>
                      </label>
                      {selected && item ? (
                        <Input
                          aria-label={`Output alias for ${source.relation}.${column.name}`}
                          value={item.alias ?? ""}
                          placeholder="output alias"
                          maxLength={63}
                          className="h-5 font-mono text-[10px]"
                          onChange={(event) =>
                            update((current) =>
                              setSelectAlias(current, item.id, event.target.value),
                            )
                          }
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        );
      })}

      <section aria-label="Aggregates" className="border-t pt-2">
        <h3 className="text-[11px] font-semibold tracking-wide uppercase">Aggregates</h3>
        {aggregateItems.length === 0 ? (
          <p className="text-muted-foreground mt-1 text-[11px]">
            Add COUNT, SUM, AVG, MIN, or MAX to summarize rows.
          </p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1">
            {aggregateItems.map((item) =>
              item.kind === "aggregate" ? (
                <li key={item.id} className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                    {aggregateText(item.aggregate)}
                  </span>
                  <Input
                    aria-label={`Output alias for ${aggregateText(item.aggregate)}`}
                    value={item.alias ?? ""}
                    placeholder="alias"
                    maxLength={63}
                    className="h-6 w-24 font-mono text-[10px]"
                    onChange={(event) =>
                      update((current) => setSelectAlias(current, item.id, event.target.value))
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive size-6"
                    aria-label={`Remove ${aggregateText(item.aggregate)}`}
                    onClick={() => update((current) => removeSelectItem(current, item.id))}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              ) : null,
            )}
          </ul>
        )}

        <div className="mt-2 flex flex-col gap-1 rounded-md border p-1.5">
          <div className="flex gap-1">
            <Select
              aria-label="Aggregate function"
              value={aggregateFunction}
              className="h-6 min-w-0 flex-1 text-[11px]"
              onChange={(event) => {
                const next = event.target.value as VisualAggregateFunction;

                setAggregateFunction(next);
                setAggregateColumn(next === "count" ? "*" : (aggregateColumns[0]?.name ?? "*"));
              }}
            >
              {(["count", "sum", "avg", "min", "max"] as const).map((fn) => (
                <option key={fn} value={fn}>
                  {AGGREGATE_LABELS[fn]}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Aggregate table"
              value={effectiveSource?.id ?? ""}
              className="h-6 min-w-0 flex-1 text-[11px]"
              onChange={(event) => {
                setAggregateSource(event.target.value);
                setAggregateColumn("*");
              }}
            >
              {definition.sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.relation}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex gap-1">
            <Select
              aria-label="Aggregate column"
              value={effectiveColumn}
              className="h-6 min-w-0 flex-1 text-[11px]"
              onChange={(event) => setAggregateColumn(event.target.value)}
            >
              {aggregateFunction === "count" ? <option value="*">* (all rows)</option> : null}
              {aggregateColumns.map((column) => (
                <option key={column.name} value={column.name}>
                  {column.name} · {column.dataType}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              size="sm"
              className="h-6 shrink-0 text-[10px]"
              aria-label="Add aggregate"
              disabled={
                !effectiveSource || (effectiveColumn === "*" && aggregateFunction !== "count")
              }
              onClick={addAggregateItem}
            >
              <Plus aria-hidden="true" />
              Add
            </Button>
          </div>
          {!structures[effectiveSource?.id ?? ""] ? (
            <p className="text-muted-foreground flex items-center gap-1 text-[10px]">
              <TriangleAlert className="size-3" aria-hidden="true" />
              Column metadata is still loading.
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
