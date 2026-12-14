"use client";

import type {
  RelationStructure,
  VisualFilterCondition,
  VisualFilterGroup,
  VisualFilterNode,
  VisualFilterOperator,
  VisualQueryDefinition,
  VisualScalar,
} from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { Select } from "@rowscope/ui/components/select";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { MAX_VISUAL_FILTER_DEPTH } from "@rowscope/validators";

import {
  FILTER_OPERATOR_LABELS,
  addFilterCondition,
  addFilterGroup,
  filterDepth,
  removeFilterNode,
  sourceLabel,
  updateFilterCondition,
  updateFilterNode,
} from "@/lib/builder";

import { BuilderValueEditor } from "./builder-value-editor";

const OPERATORS = Object.keys(FILTER_OPERATOR_LABELS) as VisualFilterOperator[];

function firstColumn(
  definition: VisualQueryDefinition,
  structures: Record<string, RelationStructure | undefined>,
): { sourceId: string; column: string } | null {
  for (const source of definition.sources) {
    const column = structures[source.id]?.columns[0];

    if (column) {
      return { sourceId: source.id, column: column.name };
    }
  }

  return null;
}

function ConditionRow({
  condition,
  definition,
  structures,
  update,
  label,
}: {
  condition: VisualFilterCondition;
  definition: VisualQueryDefinition;
  structures: Record<string, RelationStructure | undefined>;
  update: (change: (definition: VisualQueryDefinition) => VisualQueryDefinition) => void;
  label: string;
}) {
  return (
    <div className="border-border bg-card flex flex-col gap-1 rounded-md border p-1.5">
      <div className="flex flex-wrap items-center gap-1">
        <Select
          aria-label={`${label} column`}
          value={`${condition.column.sourceId}\u0000${condition.column.column}`}
          className="h-6 min-w-0 flex-1 text-[10px]"
          onChange={(event) => {
            const [sourceId = "", column = ""] = event.target.value.split("\u0000");

            update((current) =>
              updateFilterCondition(current, condition.id, {
                column: { sourceId, column },
              }),
            );
          }}
        >
          {definition.sources.map((source) => {
            const columns = structures[source.id]?.columns ?? [];

            if (columns.length === 0) {
              return null;
            }

            return (
              <optgroup key={source.id} label={sourceLabel(definition, source.id)}>
                {columns.map((column) => (
                  <option key={column.name} value={`${source.id}\u0000${column.name}`}>
                    {source.relation}.{column.name}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </Select>
        <Select
          aria-label={`${label} operator`}
          value={condition.operator}
          className="h-6 w-24 text-[10px]"
          onChange={(event) =>
            update((current) =>
              updateFilterCondition(current, condition.id, {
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
          aria-label={`Remove filter ${label}`}
          onClick={() => update((current) => removeFilterNode(current, condition.id))}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <BuilderValueEditor
          operator={condition.operator}
          value={condition.value}
          values={condition.values}
          upperValue={condition.upperValue}
          labelPrefix={label}
          onChange={(patch: {
            value?: VisualScalar | null;
            values?: VisualScalar[];
            upperValue?: VisualScalar | null;
          }) => update((current) => updateFilterCondition(current, condition.id, patch))}
        />
      </div>
    </div>
  );
}

function GroupEditor({
  group,
  depth,
  definition,
  structures,
  update,
  label,
}: {
  group: VisualFilterGroup;
  depth: number;
  definition: VisualQueryDefinition;
  structures: Record<string, RelationStructure | undefined>;
  update: (change: (definition: VisualQueryDefinition) => VisualQueryDefinition) => void;
  label: string;
}) {
  const fallback = firstColumn(definition, structures);

  return (
    <div className="border-border flex flex-col gap-1.5 rounded-md border p-1.5">
      <div className="flex items-center gap-1">
        <Select
          aria-label={`${label} combination`}
          value={group.combinator}
          className="h-6 w-24 text-[10px]"
          onChange={(event) =>
            update((current) =>
              updateFilterNode(current, group.id, (node) =>
                node.kind === "group"
                  ? { ...node, combinator: event.target.value as "and" | "or" }
                  : node,
              ),
            )
          }
        >
          <option value="and">Match all</option>
          <option value="or">Match any</option>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-1.5 text-[10px]"
          aria-label={`${label} add condition`}
          disabled={!fallback}
          onClick={() =>
            fallback && update((current) => addFilterCondition(current, group.id, fallback))
          }
        >
          <Plus aria-hidden="true" />
          Condition
        </Button>
        {depth < MAX_VISUAL_FILTER_DEPTH ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-[10px]"
            aria-label={`${label} add group`}
            onClick={() => update((current) => addFilterGroup(current, group.id))}
          >
            <Plus aria-hidden="true" />
            Group
          </Button>
        ) : null}
        {depth > 1 ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-destructive ml-auto size-5"
            aria-label={`Remove filter group ${label}`}
            onClick={() => update((current) => removeFilterNode(current, group.id))}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      {group.children.length === 0 ? (
        <p className="text-muted-foreground px-1 text-[10px]">
          No conditions. Add one or a nested group.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          {group.children.map((child: VisualFilterNode, index) =>
            child.kind === "condition" ? (
              <ConditionRow
                key={child.id}
                condition={child}
                definition={definition}
                structures={structures}
                update={update}
                label={`${label} condition ${index + 1}`}
              />
            ) : (
              <GroupEditor
                key={child.id}
                group={child}
                depth={depth + 1}
                definition={definition}
                structures={structures}
                update={update}
                label={`${label} group ${index + 1}`}
              />
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function BuilderFiltersPanel({
  definition,
  structures,
  update,
}: {
  definition: VisualQueryDefinition;
  structures: Record<string, RelationStructure | undefined>;
  update: (change: (definition: VisualQueryDefinition) => VisualQueryDefinition) => void;
}) {
  const fallback = firstColumn(definition, structures);

  return (
    <div className="flex flex-col gap-2 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold tracking-wide uppercase">WHERE</h3>
        <span className="text-muted-foreground text-[10px]">
          Depth {filterDepth(definition.where)}/{MAX_VISUAL_FILTER_DEPTH}
        </span>
      </div>

      {definition.sources.length === 0 ? (
        <p className="text-muted-foreground text-xs">Add a table first.</p>
      ) : !fallback ? (
        <p className="text-muted-foreground flex items-center gap-1 text-xs">
          <TriangleAlert className="size-3" aria-hidden="true" />
          Column metadata is still loading.
        </p>
      ) : (
        <GroupEditor
          group={definition.where}
          depth={1}
          definition={definition}
          structures={structures}
          update={update}
          label="Filter group"
        />
      )}

      <p className="text-muted-foreground text-[10px] leading-relaxed">
        Values travel as bound parameters. They never become part of the SQL text.
      </p>
    </div>
  );
}
