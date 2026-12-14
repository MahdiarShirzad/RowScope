"use client";

import type { RelationStructure, RelationSummary, SchemaInfo } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { Input } from "@rowscope/ui/components/input";
import { Select } from "@rowscope/ui/components/select";
import { cn } from "@rowscope/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Plus, RefreshCw, Search, Table2, TriangleAlert, X } from "lucide-react";
import { useState } from "react";

import { fetchRelationStructure, fetchRelations, fetchSchemas } from "@/lib/explorer-api";
import { explorerKeys, formatEstimatedRows, relationKindLabel } from "@/lib/explorer";

function matchesSearch(relation: RelationSummary, search: string): boolean {
  return relation.name.toLocaleLowerCase("en-US").includes(search.toLocaleLowerCase("en-US"));
}

export interface BuilderTablePickerProps {
  connectionId: string;
  database: string;
  initialSchema: string | null;
  addedRelations: Set<string>;
  onAdd: (schema: string, relation: RelationStructure) => void;
  onClose?: () => void;
  className?: string;
}

export function relationKey(schema: string, relation: string): string {
  return `${schema}\u0000${relation}`;
}

export function BuilderTablePicker({
  connectionId,
  database,
  initialSchema,
  addedRelations,
  onAdd,
  onClose,
  className,
}: BuilderTablePickerProps) {
  const queryClient = useQueryClient();
  const [selectedSchema, setSelectedSchema] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const schemasQuery = useQuery({
    queryKey: explorerKeys.schemas(connectionId, database, false),
    queryFn: ({ signal }) => fetchSchemas(connectionId, database, { includeSystem: false }, signal),
  });
  const schemas: SchemaInfo[] = schemasQuery.data ?? [];
  const schema =
    selectedSchema ??
    (initialSchema && schemas.some((entry) => entry.name === initialSchema)
      ? initialSchema
      : (schemas[0]?.name ?? initialSchema ?? ""));

  const relationsQuery = useQuery({
    queryKey: explorerKeys.relations(connectionId, database, schema),
    queryFn: ({ signal }) => fetchRelations(connectionId, database, schema, signal),
    enabled: schema.length > 0,
  });
  const relations = (relationsQuery.data ?? []).filter((relation) =>
    matchesSearch(relation, search.trim()),
  );

  const add = async (relation: RelationSummary) => {
    setAdding(relation.name);
    setError(null);

    try {
      const structure = await queryClient.ensureQueryData({
        queryKey: explorerKeys.structure(connectionId, database, relation.schema, relation.name),
        queryFn: ({ signal }) =>
          fetchRelationStructure(connectionId, database, relation.schema, relation.name, signal),
      });

      onAdd(relation.schema, structure);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The table could not be loaded.");
    } finally {
      setAdding(null);
    }
  };

  return (
    <aside aria-label="Tables" className={cn("bg-card flex min-h-0 flex-col border-r", className)}>
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <div className="flex items-center gap-1.5">
          <Table2 className="text-muted-foreground size-3.5" aria-hidden="true" />
          <h2 className="text-xs font-semibold tracking-tight">Tables</h2>
          <Badge variant="outline" className="text-[9px]">
            {database}
          </Badge>
        </div>
        {onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 xl:hidden"
            aria-label="Close tables panel"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col gap-1.5 border-b p-2">
        <Select
          aria-label="Table schema"
          value={schema}
          className="h-7 text-xs"
          disabled={schemasQuery.isPending || schemas.length === 0}
          onChange={(event) => {
            setSelectedSchema(event.target.value);
            setSearch("");
          }}
        >
          {schemas.length === 0 ? <option value="">No schemas</option> : null}
          {schemas.map((entry) => (
            <option key={entry.name} value={entry.name}>
              {entry.name}
            </option>
          ))}
        </Select>
        <div className="relative">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            aria-label="Search tables"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search tables…"
            className="h-7 pr-2 pl-7 text-xs"
          />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground text-[10px]">
            {relationsQuery.isFetching ? "Loading…" : `${relations.length} relations`}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-[10px]"
            aria-label="Refresh tables"
            disabled={relationsQuery.isFetching}
            onClick={() => void relationsQuery.refetch()}
          >
            <RefreshCw
              className={cn("size-3", relationsQuery.isFetching && "animate-spin")}
              aria-hidden="true"
            />
            Refresh
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {schemasQuery.isPending ? (
          <p role="status" className="text-muted-foreground flex items-center gap-2 p-2 text-xs">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            Loading schemas…
          </p>
        ) : schemasQuery.error ? (
          <div
            role="alert"
            className="text-destructive flex flex-col items-start gap-2 p-2 text-xs"
          >
            <span className="flex items-start gap-1.5">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {schemasQuery.error.message}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void schemasQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : relationsQuery.isPending ? (
          <p role="status" className="text-muted-foreground flex items-center gap-2 p-2 text-xs">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            Loading tables…
          </p>
        ) : relationsQuery.error ? (
          <div
            role="alert"
            className="text-destructive flex flex-col items-start gap-2 p-2 text-xs"
          >
            <span className="flex items-start gap-1.5">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {relationsQuery.error.message}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void relationsQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : relations.length === 0 ? (
          <p className="text-muted-foreground p-2 text-xs">
            {search.trim() ? "No table matches this search." : "This schema has no tables."}
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5" aria-label={`Tables in ${schema}`}>
            {relations.map((relation) => {
              const added = addedRelations.has(relationKey(relation.schema, relation.name));

              return (
                <li key={relation.name}>
                  <div className="hover:bg-secondary/60 group flex items-center gap-1 rounded-md px-1.5 py-1">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-[11px]" title={relation.name}>
                        {relation.name}
                      </p>
                      <p className="text-muted-foreground flex items-center gap-1 text-[9px]">
                        <span className="truncate">{relationKindLabel(relation.kind)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatEstimatedRows(relation.estimatedRows)}</span>
                      </p>
                    </div>
                    {added ? (
                      <span className="text-muted-foreground flex shrink-0 items-center gap-0.5 text-[10px]">
                        <Check className="size-3" aria-hidden="true" />
                        Added
                      </span>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 shrink-0 opacity-60 group-hover:opacity-100"
                        aria-label={`Add table ${relation.name}`}
                        title="Add table to the canvas"
                        disabled={adding !== null}
                        onClick={() => void add(relation)}
                      >
                        {adding === relation.name ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Plus aria-hidden="true" />
                        )}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {error ? (
          <p role="alert" className="text-destructive mt-2 px-2 text-[11px]">
            {error}
          </p>
        ) : null}
      </div>

      <p className="text-muted-foreground shrink-0 border-t px-3 py-2 text-[10px] leading-relaxed">
        Tables appear on the canvas with every column selected. Turn columns off in the Select
        panel.
      </p>
    </aside>
  );
}
