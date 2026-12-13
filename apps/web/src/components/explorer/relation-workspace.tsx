"use client";

import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Loader2, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { DataBrowser } from "@/components/data/data-browser";
import { fetchRelationStructure } from "@/lib/explorer-api";
import { explorerKeys } from "@/lib/explorer";

import { RelationStructureView } from "./relation-structure";

type TabKey = "data" | "structure";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "data", label: "Data" },
  { key: "structure", label: "Structure" },
];

/**
 * One relation workspace with records and structure. Structure metadata loads
 * only when its tab opens, so browsing rows never waits for catalog detail.
 */
export function RelationWorkspace({
  connectionId,
  database,
  schema,
  relation,
  onOpenRelation,
}: {
  connectionId: string;
  database: string;
  schema: string;
  relation: string;
  onOpenRelation: (schema: string, relation: string) => void;
}) {
  const [tab, setTab] = useState<TabKey>("data");

  const structureQuery = useQuery({
    queryKey: explorerKeys.structure(connectionId, database, schema, relation),
    queryFn: ({ signal }) =>
      fetchRelationStructure(connectionId, database, schema, relation, signal),
    enabled: tab === "structure",
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div
        role="tablist"
        aria-label="Relation workspace"
        className="border-border flex shrink-0 gap-1 border-b"
      >
        {TABS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            role="tab"
            aria-selected={tab === entry.key}
            onClick={() => setTab(entry.key)}
            className={cn(
              "focus-visible:ring-ring -mb-px border-b-2 px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none",
              tab === entry.key
                ? "border-foreground text-foreground"
                : "text-muted-foreground hover:text-foreground border-transparent",
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {tab === "data" ? (
        <DataBrowser
          key={`${connectionId}/${database}/${schema}/${relation}`}
          connectionId={connectionId}
          database={database}
          schema={schema}
          relation={relation}
        />
      ) : structureQuery.isPending ? (
        <p role="status" className="text-muted-foreground flex items-center gap-2 py-10 text-xs">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          Loading relation structure…
        </p>
      ) : structureQuery.error ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-destructive flex items-start gap-2 text-xs">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {structureQuery.error.message}
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void structureQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : structureQuery.data ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <RelationStructureView
            structure={structureQuery.data}
            onOpenRelation={onOpenRelation}
            onRefresh={() => void structureQuery.refetch()}
            refreshing={structureQuery.isFetching}
          />
        </div>
      ) : null}
    </div>
  );
}
