"use client";

import type { VisualQueryDefinition, VisualSortItem } from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { Input } from "@rowscope/ui/components/input";
import { Select } from "@rowscope/ui/components/select";
import { MAX_VISUAL_LIMIT, MAX_VISUAL_OFFSET } from "@rowscope/validators";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import {
  addAggregateSort,
  addColumnSort,
  aggregateText,
  moveSort,
  paginationLabel,
  removeSort,
  sourceLabel,
  updateSort,
} from "@/lib/builder";

function sortLabel(definition: VisualQueryDefinition, sort: VisualSortItem): string {
  if (sort.kind === "column" && sort.column) {
    return `${sourceLabel(definition, sort.column.sourceId)}.${sort.column.column}`;
  }

  return sort.aggregate ? aggregateText(sort.aggregate) : "Unknown sort";
}

export function BuilderSortPanel({
  definition,
  update,
}: {
  definition: VisualQueryDefinition;
  update: (change: (definition: VisualQueryDefinition) => VisualQueryDefinition) => void;
}) {
  const [choice, setChoice] = useState("");
  const choices = definition.select.map((item) => ({
    id: item.id,
    label:
      item.kind === "column"
        ? `${sourceLabel(definition, item.column.sourceId)}.${item.column.column}`
        : aggregateText(item.aggregate),
  }));
  const selectedChoice = choices.some((entry) => entry.id === choice)
    ? choice
    : (choices[0]?.id ?? "");

  const addSort = () => {
    const item = definition.select.find((entry) => entry.id === selectedChoice);

    if (!item) {
      return;
    }

    update((current) =>
      item.kind === "column"
        ? addColumnSort(current, item.column)
        : addAggregateSort(current, item.aggregate),
    );
  };

  const activePagination = paginationLabel(definition);

  return (
    <div className="flex flex-col gap-3 p-2.5">
      <section aria-label="Sort order">
        <h3 className="text-[11px] font-semibold tracking-wide uppercase">ORDER BY</h3>
        {definition.orderBy.length === 0 ? (
          <p className="text-muted-foreground mt-1 text-[11px]">No sort order yet.</p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1">
            {definition.orderBy.map((sort, index) => (
              <li
                key={sort.id}
                className="border-border flex flex-wrap items-center gap-1 rounded-md border p-1.5"
              >
                <span className="w-4 shrink-0 text-center font-mono text-[9px] text-muted-foreground">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[10px]">
                  {sortLabel(definition, sort)}
                </span>
                <Select
                  aria-label={`Sort direction ${index + 1}`}
                  value={sort.direction}
                  className="h-6 w-16 text-[10px]"
                  onChange={(event) =>
                    update((current) =>
                      updateSort(current, sort.id, {
                        direction: event.target.value as "asc" | "desc",
                      }),
                    )
                  }
                >
                  <option value="asc">ASC</option>
                  <option value="desc">DESC</option>
                </Select>
                <Select
                  aria-label={`Sort nulls ${index + 1}`}
                  value={sort.nulls}
                  className="h-6 w-24 text-[10px]"
                  onChange={(event) =>
                    update((current) =>
                      updateSort(current, sort.id, {
                        nulls: event.target.value as "default" | "first" | "last",
                      }),
                    )
                  }
                >
                  <option value="default">NULLS default</option>
                  <option value="first">NULLS FIRST</option>
                  <option value="last">NULLS LAST</option>
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-5"
                  aria-label={`Move sort ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => update((current) => moveSort(current, sort.id, -1))}
                >
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-5"
                  aria-label={`Move sort ${index + 1} down`}
                  disabled={index === definition.orderBy.length - 1}
                  onClick={() => update((current) => moveSort(current, sort.id, 1))}
                >
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive size-5"
                  aria-label={`Remove sort ${index + 1}`}
                  onClick={() => update((current) => removeSort(current, sort.id))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-1 flex gap-1">
          <Select
            aria-label="Sort column"
            value={selectedChoice}
            className="h-6 min-w-0 flex-1 text-[10px]"
            disabled={choices.length === 0}
            onChange={(event) => setChoice(event.target.value)}
          >
            {choices.length === 0 ? <option value="">No selected columns</option> : null}
            {choices.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 shrink-0 text-[10px]"
            aria-label="Add sort"
            disabled={choices.length === 0}
            onClick={addSort}
          >
            <Plus aria-hidden="true" />
            Add
          </Button>
        </div>
      </section>

      <section aria-label="Pagination" className="border-t pt-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold tracking-wide uppercase">Pagination</h3>
          {activePagination ? (
            <span className="bg-accent/30 rounded px-1.5 py-0.5 font-mono text-[9px]">
              {activePagination}
            </span>
          ) : (
            <span className="text-muted-foreground text-[9px]">No limit</span>
          )}
        </div>

        <label className="mt-1 flex items-center gap-1.5 text-[11px]">
          <input
            type="checkbox"
            aria-label="Limit rows"
            checked={definition.limit !== null}
            onChange={(event) =>
              update((current) => ({
                ...current,
                limit: event.target.checked ? 100 : null,
              }))
            }
            className="accent-primary size-3"
          />
          Limit rows
        </label>

        <div className="mt-1 flex items-center gap-2">
          <label className="text-muted-foreground flex flex-1 items-center gap-1 text-[10px]">
            LIMIT
            <Input
              aria-label="Row limit"
              type="number"
              min={1}
              max={MAX_VISUAL_LIMIT}
              value={definition.limit ?? 100}
              disabled={definition.limit === null}
              className="h-6 min-w-0 flex-1 text-[10px]"
              onChange={(event) => {
                const next = Math.min(
                  MAX_VISUAL_LIMIT,
                  Math.max(1, Math.round(Number(event.target.value) || 1)),
                );

                update((current) => ({ ...current, limit: next }));
              }}
            />
          </label>
          <label className="text-muted-foreground flex flex-1 items-center gap-1 text-[10px]">
            OFFSET
            <Input
              aria-label="Row offset"
              type="number"
              min={0}
              max={MAX_VISUAL_OFFSET}
              value={definition.offset ?? ""}
              placeholder="0"
              className="h-6 min-w-0 flex-1 text-[10px]"
              onChange={(event) => {
                const raw = event.target.value;
                const next =
                  raw === ""
                    ? null
                    : Math.min(MAX_VISUAL_OFFSET, Math.max(0, Math.round(Number(raw) || 0)));

                update((current) => ({ ...current, offset: next }));
              }}
            />
          </label>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1 h-5 px-1 text-[10px]"
          aria-label="Clear pagination"
          disabled={definition.limit === null && definition.offset === null}
          onClick={() => update((current) => ({ ...current, limit: null, offset: null }))}
        >
          Clear pagination
        </Button>
      </section>
    </div>
  );
}
