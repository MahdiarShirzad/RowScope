"use client";

import type { ConnectionSummary, RelationSummary, SchemaInfo } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { cn } from "@rowscope/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  Folder,
  FolderOpen,
  Layers,
  Loader2,
  RefreshCw,
  Table2,
  TriangleAlert,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { fetchDatabases, fetchRelations, fetchSchemas } from "@/lib/explorer-api";
import {
  explorerKeys,
  formatEstimatedRows,
  groupRelations,
  type ExplorerSelection,
} from "@/lib/explorer";

function StateMessage({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: "muted" | "error";
}) {
  return (
    <p
      className={cn(
        "px-2 py-1.5 text-[11px] leading-relaxed",
        tone === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

function LoadingRow({ label }: { label: string }) {
  return (
    <p
      role="status"
      className="text-muted-foreground flex items-center gap-1.5 px-2 py-1.5 text-[11px]"
    >
      <Loader2 className="size-3 animate-spin" aria-hidden="true" />
      {label}
    </p>
  );
}

function ErrorRow({ message }: { message: string }) {
  return (
    <p role="alert" className="text-destructive flex items-start gap-1.5 px-2 py-1.5 text-[11px]">
      <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
      <span className="leading-relaxed">{message}</span>
    </p>
  );
}

function TreeRow({
  depth,
  expandable,
  expanded,
  selected,
  icon,
  label,
  meta,
  onToggle,
  onSelect,
}: {
  depth: number;
  expandable: boolean;
  expanded: boolean;
  selected: boolean;
  icon: ReactNode;
  label: string;
  meta?: ReactNode;
  onToggle?: () => void;
  onSelect?: () => void;
}) {
  return (
    <div
      className={cn(
        "group flex items-center gap-0.5 rounded-md pr-1",
        selected ? "bg-accent/40 text-foreground" : "hover:bg-secondary/70",
      )}
      style={{ paddingLeft: `${depth * 12}px` }}
    >
      {expandable ? (
        <button
          type="button"
          onClick={onToggle}
          aria-label={expanded ? `Collapse ${label}` : `Expand ${label}`}
          aria-expanded={expanded}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex size-5 shrink-0 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none"
        >
          {expanded ? (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5" aria-hidden="true" />
          )}
        </button>
      ) : (
        <span className="size-5 shrink-0" aria-hidden="true" />
      )}

      <button
        type="button"
        onClick={onSelect ?? onToggle}
        aria-current={selected ? "true" : undefined}
        className="focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-1.5 rounded-sm py-1 pr-1 text-left text-[13px] focus-visible:ring-2 focus-visible:outline-none"
      >
        <span className="text-muted-foreground shrink-0" aria-hidden="true">
          {icon}
        </span>
        <span className="truncate">{label}</span>
        {meta ? <span className="text-muted-foreground ml-auto shrink-0 text-[10px]">{meta}</span> : null}
      </button>
    </div>
  );
}

function relationIcon(relation: RelationSummary, className = "size-3.5") {
  switch (relation.kind) {
    case "view":
      return <Eye className={className} aria-hidden="true" />;
    case "materialized_view":
      return <Layers className={className} aria-hidden="true" />;
    case "foreign_table":
      return <Boxes className={className} aria-hidden="true" />;
    default:
      return <Table2 className={className} aria-hidden="true" />;
  }
}

function SchemaNode({
  connectionId,
  database,
  schema,
  selection,
  onSelect,
}: {
  connectionId: string;
  database: string;
  schema: SchemaInfo;
  selection: ExplorerSelection;
  onSelect: (selection: ExplorerSelection) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    tables: true,
    views: true,
    materialized_views: true,
    other: true,
  });
  const relationsQuery = useQuery({
    queryKey: explorerKeys.relations(connectionId, database, schema.name),
    queryFn: ({ signal }) => fetchRelations(connectionId, database, schema.name, signal),
    enabled: expanded,
  });

  const groups = groupRelations(relationsQuery.data ?? []);
  const selected = selection.schema === schema.name && !selection.relation;

  return (
    <div>
      <TreeRow
        depth={2}
        expandable
        expanded={expanded}
        selected={selected}
        icon={<Folder className="size-3.5" aria-hidden="true" />}
        label={schema.name}
        meta={schema.isSystem ? "system" : undefined}
        onToggle={() => setExpanded((value) => !value)}
        onSelect={() => {
          setExpanded(true);
          onSelect({ database, schema: schema.name, relation: null });
        }}
      />

      {expanded ? (
        <div>
          {relationsQuery.isPending ? <LoadingRow label="Loading relations…" /> : null}
          {relationsQuery.error ? <ErrorRow message={relationsQuery.error.message} /> : null}
          {relationsQuery.isSuccess && relationsQuery.data.length === 0 ? (
            <StateMessage>No tables or views in this schema.</StateMessage>
          ) : null}

          {groups.map((group) => {
            const open = openGroups[group.key] ?? true;

            return (
              <div key={group.key}>
                <TreeRow
                  depth={3}
                  expandable
                  expanded={open}
                  selected={false}
                  icon={<FolderOpen className="size-3.5" aria-hidden="true" />}
                  label={group.label}
                  meta={group.relations.length}
                  onToggle={() =>
                    setOpenGroups((current) => ({ ...current, [group.key]: !open }))
                  }
                />
                {open ? (
                  <ul className="flex flex-col">
                    {group.relations.map((relation) => (
                      <li key={`${relation.schema}.${relation.name}`}>
                        <TreeRow
                          depth={4}
                          expandable={false}
                          expanded={false}
                          selected={
                            selection.schema === relation.schema &&
                            selection.relation === relation.name
                          }
                          icon={relationIcon(relation)}
                          label={relation.name}
                          meta={formatEstimatedRows(relation.estimatedRows)}
                          onSelect={() =>
                            onSelect({
                              database,
                              schema: relation.schema,
                              relation: relation.name,
                            })
                          }
                        />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function DatabaseNode({
  connectionId,
  databaseName,
  includeSystem,
  selection,
  onSelect,
}: {
  connectionId: string;
  databaseName: string;
  includeSystem: boolean;
  selection: ExplorerSelection;
  onSelect: (selection: ExplorerSelection) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const schemasQuery = useQuery({
    queryKey: explorerKeys.schemas(connectionId, databaseName, includeSystem),
    queryFn: ({ signal }) =>
      fetchSchemas(connectionId, databaseName, { includeSystem }, signal),
    enabled: expanded,
  });

  const selected = selection.database === databaseName && !selection.schema;

  return (
    <div>
      <TreeRow
        depth={1}
        expandable
        expanded={expanded}
        selected={selected}
        icon={<Database className="size-3.5" aria-hidden="true" />}
        label={databaseName}
        onToggle={() => setExpanded((value) => !value)}
        onSelect={() => {
          setExpanded(true);
          onSelect({ database: databaseName, schema: null, relation: null });
        }}
      />

      {expanded ? (
        <div>
          {schemasQuery.isPending ? <LoadingRow label="Loading schemas…" /> : null}
          {schemasQuery.error ? <ErrorRow message={schemasQuery.error.message} /> : null}
          {schemasQuery.isSuccess && schemasQuery.data.length === 0 ? (
            <StateMessage>No schemas are visible to this user.</StateMessage>
          ) : null}
          {schemasQuery.data?.map((schema) => (
            <SchemaNode
              key={schema.name}
              connectionId={connectionId}
              database={databaseName}
              schema={schema}
              selection={selection}
              onSelect={onSelect}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ExplorerTree({
  connection,
  selection,
  includeSystem,
  onToggleSystemSchemas,
  onSelect,
}: {
  connection: ConnectionSummary;
  selection: ExplorerSelection;
  includeSystem: boolean;
  onToggleSystemSchemas: (value: boolean) => void;
  onSelect: (selection: ExplorerSelection) => void;
}) {
  const [includeTemplates, setIncludeTemplates] = useState(false);
  const databasesQuery = useQuery({
    queryKey: explorerKeys.databases(connection.id, includeTemplates),
    queryFn: ({ signal }) => fetchDatabases(connection.id, { includeTemplates }, signal),
    enabled: connection.status === "connected",
  });

  if (connection.status !== "connected") {
    return (
      <div className="border-border mx-2 mb-2 rounded-md border border-dashed px-2.5 py-2">
        <p className="text-muted-foreground text-[11px] leading-relaxed">
          Connect to browse this server&apos;s databases.
        </p>
      </div>
    );
  }

  const databases = databasesQuery.data ?? [];

  return (
    <div className="border-border mx-2 mb-2 flex flex-col gap-1 rounded-md border px-1 py-1.5">
      <div className="flex items-center justify-between gap-1 px-1">
        <span className="text-muted-foreground text-[10px] font-medium tracking-wide uppercase">
          Databases
        </span>
        <div className="flex items-center gap-1">
          <Badge variant="secondary" className="px-1.5 py-0 text-[10px] tabular-nums">
            {databasesQuery.isSuccess ? databases.length : "—"}
          </Badge>
          <button
            type="button"
            onClick={() => void databasesQuery.refetch()}
            aria-label="Refresh databases"
            title="Refresh databases"
            disabled={databasesQuery.isFetching}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex size-5 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none"
          >
            <RefreshCw
              className={cn("size-3", databasesQuery.isFetching && "animate-spin")}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {databasesQuery.isPending ? <LoadingRow label="Loading databases…" /> : null}
      {databasesQuery.error ? (
        <div>
          <ErrorRow message={databasesQuery.error.message} />
          <button
            type="button"
            onClick={() => void databasesQuery.refetch()}
            className="text-muted-foreground hover:text-foreground ml-6 text-[11px] underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      ) : null}
      {databasesQuery.isSuccess && databases.length === 0 ? (
        <StateMessage>No databases are visible to this user.</StateMessage>
      ) : null}

      {databases.map((database) => (
        <DatabaseNode
          key={database.name}
          connectionId={connection.id}
          databaseName={database.name}
          includeSystem={includeSystem}
          selection={selection}
          onSelect={onSelect}
        />
      ))}

      <div className="border-border mt-1 flex flex-col gap-1 border-t px-1 pt-1.5">
        <label className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
          <input
            type="checkbox"
            checked={includeTemplates}
            onChange={(event) => setIncludeTemplates(event.target.checked)}
            className="accent-primary size-3"
          />
          Show template databases
        </label>
        <label className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
          <input
            type="checkbox"
            checked={includeSystem}
            onChange={(event) => onToggleSystemSchemas(event.target.checked)}
            className="accent-primary size-3"
          />
          Show system schemas
        </label>
      </div>
    </div>
  );
}
