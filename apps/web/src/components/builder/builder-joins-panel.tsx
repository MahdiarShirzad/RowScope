"use client";

import type {
  RelationStructure,
  VisualJoinOperator,
  VisualJoinType,
  VisualQueryDefinition,
} from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { Select } from "@rowscope/ui/components/select";
import { cn } from "@rowscope/ui/lib/utils";
import { GitBranch, Link2, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useState } from "react";

import {
  JOIN_TYPE_LABELS,
  addJoin,
  addJoinCondition,
  joinFromSuggestion,
  joinedSourceIds,
  newId,
  removeJoin,
  removeJoinCondition,
  sourceLabel,
  suggestedJoins,
  updateJoinType,
  type JoinSuggestion,
} from "@/lib/builder";

const JOIN_OPERATORS: Array<{ value: VisualJoinOperator; label: string }> = [
  { value: "eq", label: "=" },
  { value: "neq", label: "≠" },
  { value: "lt", label: "<" },
  { value: "lte", label: "≤" },
  { value: "gt", label: ">" },
  { value: "gte", label: "≥" },
];

function AddJoinCondition({
  definition,
  structures,
  joinId,
  leftSourceId,
  rightSourceId,
  update,
}: {
  definition: VisualQueryDefinition;
  structures: Record<string, RelationStructure | undefined>;
  joinId: string;
  leftSourceId: string;
  rightSourceId: string;
  update: (change: (definition: VisualQueryDefinition) => VisualQueryDefinition) => void;
}) {
  const leftColumns = structures[leftSourceId]?.columns ?? [];
  const rightColumns = structures[rightSourceId]?.columns ?? [];
  const [leftColumn, setLeftColumn] = useState("");
  const [rightColumn, setRightColumn] = useState("");
  const [operator, setOperator] = useState<VisualJoinOperator>("eq");
  const effectiveLeft = leftColumns.some((column) => column.name === leftColumn)
    ? leftColumn
    : (leftColumns[0]?.name ?? "");
  const effectiveRight = rightColumns.some((column) => column.name === rightColumn)
    ? rightColumn
    : (rightColumns[0]?.name ?? "");

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      <Select
        aria-label="New join condition left column"
        value={effectiveLeft}
        className="h-6 min-w-0 flex-1 text-[10px]"
        onChange={(event) => setLeftColumn(event.target.value)}
      >
        {leftColumns.map((column) => (
          <option key={column.name} value={column.name}>
            {sourceLabel(definition, leftSourceId)}.{column.name}
          </option>
        ))}
      </Select>
      <Select
        aria-label="New join condition operator"
        value={operator}
        className="h-6 w-12 text-[10px]"
        onChange={(event) => setOperator(event.target.value as VisualJoinOperator)}
      >
        {JOIN_OPERATORS.map((entry) => (
          <option key={entry.value} value={entry.value}>
            {entry.label}
          </option>
        ))}
      </Select>
      <Select
        aria-label="New join condition right column"
        value={effectiveRight}
        className="h-6 min-w-0 flex-1 text-[10px]"
        onChange={(event) => setRightColumn(event.target.value)}
      >
        {rightColumns.map((column) => (
          <option key={column.name} value={column.name}>
            {sourceLabel(definition, rightSourceId)}.{column.name}
          </option>
        ))}
      </Select>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-6 shrink-0 px-1.5 text-[10px]"
        aria-label="Add join condition"
        disabled={!effectiveLeft || !effectiveRight}
        onClick={() =>
          update((current) =>
            addJoinCondition(current, joinId, {
              left: { sourceId: leftSourceId, column: effectiveLeft },
              right: { sourceId: rightSourceId, column: effectiveRight },
              operator,
            }),
          )
        }
      >
        <Plus aria-hidden="true" />
        Condition
      </Button>
    </div>
  );
}

function SuggestionCard({
  definition,
  suggestion,
  onAdd,
}: {
  definition: VisualQueryDefinition;
  suggestion: JoinSuggestion;
  onAdd: () => void;
}) {
  return (
    <li className="border-border rounded-md border p-1.5">
      <div className="flex items-center gap-1">
        <Link2 className="text-muted-foreground size-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-mono text-[10px]">
          {suggestion.foreignKeyName}
        </span>
        <Button
          type="button"
          size="sm"
          className="h-5 shrink-0 px-1.5 text-[10px]"
          aria-label={`Add suggested join ${suggestion.foreignKeyName}`}
          onClick={onAdd}
        >
          Add
        </Button>
      </div>
      <ul className="mt-1 flex flex-col gap-0.5">
        {suggestion.conditions.map((condition) => (
          <li
            key={`${condition.leftColumn}-${condition.rightColumn}`}
            className="text-muted-foreground truncate font-mono text-[9px]"
          >
            {sourceLabel(definition, suggestion.leftSourceId)}.{condition.leftColumn} ={" "}
            {sourceLabel(definition, suggestion.rightSourceId)}.{condition.rightColumn}
          </li>
        ))}
      </ul>
    </li>
  );
}

export function BuilderJoinsPanel({
  definition,
  structures,
  update,
}: {
  definition: VisualQueryDefinition;
  structures: Record<string, RelationStructure | undefined>;
  update: (change: (definition: VisualQueryDefinition) => VisualQueryDefinition) => void;
}) {
  const joined = joinedSourceIds(definition);
  const unjoined = definition.sources.filter((source) => !joined.has(source.id));
  const suggestions = suggestedJoins(definition, structures);
  const joinedSources = definition.sources.filter((source) => joined.has(source.id));
  const [leftSourceId, setLeftSourceId] = useState("");
  const [rightSourceId, setRightSourceId] = useState("");
  const [type, setType] = useState<VisualJoinType>("inner");
  const [leftColumn, setLeftColumn] = useState("");
  const [rightColumn, setRightColumn] = useState("");
  const [operator, setOperator] = useState<VisualJoinOperator>("eq");

  const effectiveLeft =
    joinedSources.find((source) => source.id === leftSourceId) ?? joinedSources[0];
  const effectiveRight = unjoined.find((source) => source.id === rightSourceId) ?? unjoined[0];
  const leftColumns = effectiveLeft ? (structures[effectiveLeft.id]?.columns ?? []) : [];
  const rightColumns = effectiveRight ? (structures[effectiveRight.id]?.columns ?? []) : [];
  const effectiveLeftColumn = leftColumns.some((column) => column.name === leftColumn)
    ? leftColumn
    : (leftColumns[0]?.name ?? "");
  const effectiveRightColumn = rightColumns.some((column) => column.name === rightColumn)
    ? rightColumn
    : (rightColumns[0]?.name ?? "");

  const addManualJoin = () => {
    if (!effectiveLeft || !effectiveRight) {
      return;
    }

    update((current) =>
      addJoin(current, {
        id: newId(),
        type,
        leftSourceId: effectiveLeft.id,
        rightSourceId: effectiveRight.id,
        conditions:
          type === "cross"
            ? []
            : [
                {
                  id: newId(),
                  left: { sourceId: effectiveLeft.id, column: effectiveLeftColumn },
                  right: { sourceId: effectiveRight.id, column: effectiveRightColumn },
                  operator,
                },
              ],
      }),
    );
  };

  return (
    <div className="flex flex-col gap-3 p-2.5">
      <section aria-label="Join status">
        <h3 className="text-[11px] font-semibold tracking-wide uppercase">Tables</h3>
        <ul className="mt-1 flex flex-wrap gap-1">
          {definition.sources.map((source, index) => {
            const isJoined = joined.has(source.id);

            return (
              <li key={source.id}>
                <Badge
                  variant={isJoined ? "outline" : "destructive"}
                  className="max-w-full gap-1 font-mono text-[9px]"
                >
                  {!isJoined ? <TriangleAlert className="size-2.5" aria-hidden="true" /> : null}
                  {index === 0 ? "FROM " : ""}
                  {source.relation}
                </Badge>
              </li>
            );
          })}
        </ul>
        {unjoined.length > 0 ? (
          <p className="text-destructive mt-1 flex items-start gap-1 text-[10px] leading-relaxed">
            <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
            {unjoined.length === 1
              ? `Table "${unjoined[0]?.relation}" is not joined.`
              : `${unjoined.length} tables are not joined.`}{" "}
            Join every table before you run the query.
          </p>
        ) : null}
      </section>

      <section aria-label="Joins">
        <h3 className="text-[11px] font-semibold tracking-wide uppercase">Joins</h3>
        {definition.joins.length === 0 ? (
          <p className="text-muted-foreground mt-1 text-[11px]">
            Add a second table, then join it here or use a foreign-key suggestion.
          </p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1.5">
            {definition.joins.map((join) => (
              <li key={join.id} className="border-border rounded-md border p-1.5">
                <div className="flex items-center gap-1">
                  <GitBranch className="text-muted-foreground size-3 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-[10px]">
                    {sourceLabel(definition, join.leftSourceId)} →{" "}
                    {sourceLabel(definition, join.rightSourceId)}
                  </span>
                  <Select
                    aria-label={`Join type ${sourceLabel(definition, join.leftSourceId)} to ${sourceLabel(
                      definition,
                      join.rightSourceId,
                    )}`}
                    value={join.type}
                    className="h-6 w-28 shrink-0 text-[10px]"
                    onChange={(event) =>
                      update((current) =>
                        updateJoinType(current, join.id, event.target.value as VisualJoinType),
                      )
                    }
                  >
                    {(Object.keys(JOIN_TYPE_LABELS) as VisualJoinType[]).map((value) => (
                      <option key={value} value={value}>
                        {JOIN_TYPE_LABELS[value]}
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive size-6 shrink-0"
                    aria-label={`Remove join from ${sourceLabel(definition, join.rightSourceId)}`}
                    onClick={() => update((current) => removeJoin(current, join.id))}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>

                {join.type === "cross" ? (
                  <p className="text-muted-foreground mt-1 text-[10px]">
                    CROSS JOIN · every row pair is returned.
                  </p>
                ) : (
                  <>
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {join.conditions.map((condition) => (
                        <li
                          key={condition.id}
                          className="group flex items-center gap-1 font-mono text-[9px]"
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {sourceLabel(definition, condition.left.sourceId)}.
                            {condition.left.column}{" "}
                            {JOIN_OPERATORS.find((entry) => entry.value === condition.operator)
                              ?.label ?? "="}{" "}
                            {sourceLabel(definition, condition.right.sourceId)}.
                            {condition.right.column}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground hover:text-destructive size-4 opacity-60 group-hover:opacity-100"
                            aria-label={`Remove join condition ${condition.left.column}`}
                            onClick={() =>
                              update((current) =>
                                removeJoinCondition(current, join.id, condition.id),
                              )
                            }
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                    {join.conditions.length === 0 ? (
                      <p className="text-destructive mt-1 flex items-center gap-1 text-[10px]">
                        <TriangleAlert className="size-3" aria-hidden="true" />
                        This join needs a condition.
                      </p>
                    ) : null}
                    <AddJoinCondition
                      definition={definition}
                      structures={structures}
                      joinId={join.id}
                      leftSourceId={join.leftSourceId}
                      rightSourceId={join.rightSourceId}
                      update={update}
                    />
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {unjoined.length > 0 && suggestions.length > 0 ? (
        <section aria-label="Suggested joins">
          <h3 className="text-[11px] font-semibold tracking-wide uppercase">Suggested joins</h3>
          <ul className="mt-1 flex flex-col gap-1">
            {suggestions.map((suggestion) => (
              <SuggestionCard
                key={suggestion.key}
                definition={definition}
                suggestion={suggestion}
                onAdd={() => update((current) => joinFromSuggestion(current, suggestion))}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {unjoined.length > 0 ? (
        <section aria-label="Manual join">
          <details className="border-border rounded-md border">
            <summary className="hover:bg-secondary/60 cursor-pointer list-none px-2 py-1.5 text-[11px] font-medium">
              Add a manual join
            </summary>
            <div className="flex flex-col gap-1 border-t p-1.5">
              <Select
                aria-label="Manual join type"
                value={type}
                className="h-6 text-[10px]"
                onChange={(event) => setType(event.target.value as VisualJoinType)}
              >
                {(Object.keys(JOIN_TYPE_LABELS) as VisualJoinType[]).map((value) => (
                  <option key={value} value={value}>
                    {JOIN_TYPE_LABELS[value]}
                  </option>
                ))}
              </Select>
              <div className="flex gap-1">
                <Select
                  aria-label="Manual join left table"
                  value={effectiveLeft?.id ?? ""}
                  className="h-6 min-w-0 flex-1 text-[10px]"
                  onChange={(event) => setLeftSourceId(event.target.value)}
                >
                  {joinedSources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.relation}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Manual join right table"
                  value={effectiveRight?.id ?? ""}
                  className="h-6 min-w-0 flex-1 text-[10px]"
                  onChange={(event) => setRightSourceId(event.target.value)}
                >
                  {unjoined.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.relation}
                    </option>
                  ))}
                </Select>
              </div>
              {type !== "cross" ? (
                <>
                  <div className="flex gap-1">
                    <Select
                      aria-label="Manual join left column"
                      value={effectiveLeftColumn}
                      className="h-6 min-w-0 flex-1 text-[10px]"
                      onChange={(event) => setLeftColumn(event.target.value)}
                    >
                      {leftColumns.map((column) => (
                        <option key={column.name} value={column.name}>
                          {column.name}
                        </option>
                      ))}
                    </Select>
                    <Select
                      aria-label="Manual join operator"
                      value={operator}
                      className="h-6 w-12 text-[10px]"
                      onChange={(event) => setOperator(event.target.value as VisualJoinOperator)}
                    >
                      {JOIN_OPERATORS.map((entry) => (
                        <option key={entry.value} value={entry.value}>
                          {entry.label}
                        </option>
                      ))}
                    </Select>
                    <Select
                      aria-label="Manual join right column"
                      value={effectiveRightColumn}
                      className="h-6 min-w-0 flex-1 text-[10px]"
                      onChange={(event) => setRightColumn(event.target.value)}
                    >
                      {rightColumns.map((column) => (
                        <option key={column.name} value={column.name}>
                          {column.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                </>
              ) : (
                <p className="text-muted-foreground text-[10px]">
                  A CROSS JOIN needs no condition and can return many rows.
                </p>
              )}
              <Button
                type="button"
                size="sm"
                className={cn("h-6 text-[10px]")}
                aria-label="Add manual join"
                disabled={
                  !effectiveLeft ||
                  !effectiveRight ||
                  (type !== "cross" && (!effectiveLeftColumn || !effectiveRightColumn))
                }
                onClick={addManualJoin}
              >
                <Plus aria-hidden="true" />
                Add join
              </Button>
            </div>
          </details>
        </section>
      ) : (
        <p className="text-muted-foreground flex items-center gap-1 text-[10px]">
          <Link2 className="size-3" aria-hidden="true" />
          Every table is joined.
        </p>
      )}
    </div>
  );
}
