"use client";

import type { RelationStructure, VisualQueryDefinition } from "@rowscope/shared-types";
import { cn } from "@rowscope/ui/lib/utils";
import { X } from "lucide-react";

import { countConditions } from "@/lib/builder";

import { BuilderFiltersPanel } from "./builder-filters-panel";
import { BuilderGroupPanel } from "./builder-group-panel";
import { BuilderJoinsPanel } from "./builder-joins-panel";
import { BuilderSelectPanel } from "./builder-select-panel";
import { BuilderSortPanel } from "./builder-sort-panel";

export type BuilderConfigTab = "select" | "joins" | "filters" | "group" | "sort";

export const BUILDER_CONFIG_TABS: Array<{ key: BuilderConfigTab; label: string }> = [
  { key: "select", label: "Select" },
  { key: "joins", label: "Joins" },
  { key: "filters", label: "Filters" },
  { key: "group", label: "Group" },
  { key: "sort", label: "Sort" },
];

function tabCount(tab: BuilderConfigTab, definition: VisualQueryDefinition): number {
  switch (tab) {
    case "select":
      return definition.select.length;
    case "joins":
      return definition.joins.length;
    case "filters":
      return countConditions(definition.where);
    case "group":
      return definition.groupBy.length + definition.having.length;
    case "sort":
      return definition.orderBy.length;
  }
}

export function BuilderConfigPanel({
  definition,
  structures,
  update,
  tab,
  onTabChange,
  onClose,
  className,
  style,
}: {
  definition: VisualQueryDefinition;
  structures: Record<string, RelationStructure | undefined>;
  update: (change: (definition: VisualQueryDefinition) => VisualQueryDefinition) => void;
  tab: BuilderConfigTab;
  onTabChange: (tab: BuilderConfigTab) => void;
  onClose?: () => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <aside
      aria-label="Query configuration"
      className={cn("bg-card flex min-h-0 flex-col border-l", className)}
      style={style}
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <h2 className="text-xs font-semibold tracking-tight">Configure</h2>
        {onClose ? (
          <button
            type="button"
            aria-label="Close configure panel"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground xl:hidden"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div
        role="tablist"
        aria-label="Query configuration sections"
        className="bg-card flex shrink-0 items-center gap-0.5 overflow-x-auto border-b px-1"
      >
        {BUILDER_CONFIG_TABS.map((entry) => {
          const count = tabCount(entry.key, definition);

          return (
            <button
              key={entry.key}
              type="button"
              role="tab"
              aria-selected={tab === entry.key}
              onClick={() => onTabChange(entry.key)}
              className={cn(
                "focus-visible:ring-ring -mb-px shrink-0 border-b-2 px-1.5 py-1.5 text-[10px] font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none",
                tab === entry.key
                  ? "border-foreground text-foreground"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {entry.label}
              {count > 0 ? (
                <span className="bg-secondary ml-1 rounded px-1 font-mono text-[9px]">{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "select" ? (
          <BuilderSelectPanel definition={definition} structures={structures} update={update} />
        ) : tab === "joins" ? (
          <BuilderJoinsPanel definition={definition} structures={structures} update={update} />
        ) : tab === "filters" ? (
          <BuilderFiltersPanel definition={definition} structures={structures} update={update} />
        ) : tab === "group" ? (
          <BuilderGroupPanel definition={definition} structures={structures} update={update} />
        ) : (
          <BuilderSortPanel definition={definition} update={update} />
        )}
      </div>
    </aside>
  );
}
