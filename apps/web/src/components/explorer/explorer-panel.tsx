"use client";

import type { ConnectionSummary } from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Code2,
  Database,
  Loader2,
  MousePointerClick,
  RefreshCw,
  TriangleAlert,
  Workflow,
} from "lucide-react";

import { fetchDatabases, fetchRelations, fetchSchemas } from "@/lib/explorer-api";
import { breadcrumbs, explorerKeys, type ExplorerSelection } from "@/lib/explorer";

import { DatabaseOverview, SchemaOverview } from "./overviews";
import { RelationWorkspace } from "./relation-workspace";

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="border-destructive/30 bg-destructive/5 text-destructive flex flex-col items-start gap-2 rounded-md border px-3 py-3 text-xs leading-relaxed"
    >
      <span className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {message}
      </span>
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

function Pending({ label }: { label: string }) {
  return (
    <p role="status" className="text-muted-foreground flex items-center gap-2 py-10 text-xs">
      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      {label}
    </p>
  );
}

export function ExplorerPanel({
  connection,
  selection,
  includeSystem,
  onToggleSystemSchemas,
  onSelect,
  onOpenSql,
  onOpenBuilder,
}: {
  connection: ConnectionSummary;
  selection: ExplorerSelection;
  includeSystem: boolean;
  onToggleSystemSchemas: (value: boolean) => void;
  onSelect: (selection: ExplorerSelection) => void;
  onOpenSql?: () => void;
  onOpenBuilder?: () => void;
}) {
  const queryClient = useQueryClient();
  const connected = connection.status === "connected";
  const databaseName = selection.database;
  const schemaName = selection.schema;
  const relationName = selection.relation;

  const databasesQuery = useQuery({
    queryKey: explorerKeys.databases(connection.id, false),
    queryFn: ({ signal }) => fetchDatabases(connection.id, { includeTemplates: false }, signal),
    enabled: connected && databaseName !== null,
  });

  const schemasQuery = useQuery({
    queryKey: explorerKeys.schemas(connection.id, databaseName ?? "", includeSystem),
    queryFn: ({ signal }) =>
      fetchSchemas(connection.id, databaseName ?? "", { includeSystem }, signal),
    enabled: connected && databaseName !== null && schemaName === null,
  });

  const relationsQuery = useQuery({
    queryKey: explorerKeys.relations(connection.id, databaseName ?? "", schemaName ?? ""),
    queryFn: ({ signal }) =>
      fetchRelations(connection.id, databaseName ?? "", schemaName ?? "", signal),
    enabled: connected && databaseName !== null && schemaName !== null && relationName === null,
  });

  const refreshing =
    databasesQuery.isFetching || schemasQuery.isFetching || relationsQuery.isFetching;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: explorerKeys.all(connection.id) });
  };

  const trail = breadcrumbs(connection.name, selection);

  const selectedDatabase = databasesQuery.data?.find((entry) => entry.name === databaseName);

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="bg-card flex h-10 shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-4">
        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex min-w-0 items-center gap-1 text-xs">
            {trail.map((crumb, index) => {
              const isLast = index === trail.length - 1;
              const crumbSelection: ExplorerSelection =
                crumb.kind === "database"
                  ? { database: databaseName, schema: null, relation: null }
                  : crumb.kind === "schema"
                    ? { database: databaseName, schema: schemaName, relation: null }
                    : { database: null, schema: null, relation: null };

              return (
                <li
                  key={`${crumb.kind}-${crumb.label}`}
                  className="flex min-w-0 items-center gap-1"
                >
                  {index > 0 ? (
                    <span className="text-muted-foreground" aria-hidden="true">
                      /
                    </span>
                  ) : null}
                  {isLast ? (
                    <span className="truncate font-medium" aria-current="page">
                      {crumb.label}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelect(crumbSelection)}
                      className={cn(
                        "text-muted-foreground hover:text-foreground truncate rounded-sm",
                        "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none",
                      )}
                    >
                      {crumb.label}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="flex shrink-0 items-center gap-1">
          {onOpenBuilder ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6"
              aria-label="Open query builder"
              onClick={onOpenBuilder}
              disabled={!connected}
            >
              <Workflow aria-hidden="true" />
              Builder
            </Button>
          ) : null}
          {onOpenSql ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6"
              aria-label="Open SQL workspace"
              onClick={onOpenSql}
              disabled={!connected}
            >
              <Code2 aria-hidden="true" />
              SQL
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground size-6 shrink-0"
            aria-label="Refresh metadata"
            title="Refresh metadata"
            onClick={refresh}
            disabled={!connected || refreshing}
          >
            <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} />
          </Button>
        </div>
      </div>

      <section
        className={cn(
          "p-4 sm:p-6",
          relationName !== null
            ? "flex min-h-0 flex-1 flex-col overflow-hidden"
            : "flex-1 overflow-y-auto",
        )}
      >
        <div
          className={cn(
            "mx-auto w-full",
            relationName !== null ? "flex min-h-0 max-w-7xl flex-1 flex-col" : "max-w-5xl",
          )}
        >
          {!connected ? (
            <div className="my-16 max-w-sm text-center md:mx-auto">
              <div className="border-border bg-card mx-auto flex size-10 items-center justify-center rounded-md border">
                <Database className="text-muted-foreground size-5" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-base font-semibold tracking-tight">Database explorer</h1>
              <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
                Connect this saved connection to browse its databases, schemas, tables, and views.
              </p>
            </div>
          ) : selection.database === null ? (
            <div className="my-16 max-w-md text-center md:mx-auto">
              <div className="border-border bg-card mx-auto flex size-10 items-center justify-center rounded-md border">
                <MousePointerClick className="text-muted-foreground size-5" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-base font-semibold tracking-tight">
                Browse {connection.name}
              </h1>
              <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
                Pick a database in the sidebar to load its schemas. Expand a schema to see its
                tables and views.
              </p>
            </div>
          ) : relationName !== null ? (
            <RelationWorkspace
              connectionId={connection.id}
              database={databaseName ?? ""}
              schema={schemaName ?? ""}
              relation={relationName ?? ""}
              onOpenRelation={(schema, relation) =>
                onSelect({ database: databaseName, schema, relation })
              }
            />
          ) : schemaName !== null ? (
            relationsQuery.isPending ? (
              <Pending label="Loading relations…" />
            ) : relationsQuery.error ? (
              <ErrorCard
                message={relationsQuery.error.message}
                onRetry={() => void relationsQuery.refetch()}
              />
            ) : (
              <SchemaOverview
                database={selection.database}
                schema={schemaName}
                relations={relationsQuery.data ?? []}
                onSelectRelation={(schema, relation) =>
                  onSelect({ database: databaseName, schema, relation })
                }
                onRefresh={() => void relationsQuery.refetch()}
                refreshing={relationsQuery.isFetching}
              />
            )
          ) : selectedDatabase ? (
            <DatabaseOverview
              database={selectedDatabase}
              schemas={schemasQuery.data ?? []}
              schemasPending={schemasQuery.isPending}
              schemasError={schemasQuery.error}
              includeSystem={includeSystem}
              onToggleSystemSchemas={onToggleSystemSchemas}
              onSelectSchema={(schema) =>
                onSelect({ database: databaseName, schema, relation: null })
              }
              onRefresh={() => {
                void databasesQuery.refetch();
                void schemasQuery.refetch();
              }}
              refreshing={refreshing}
            />
          ) : databasesQuery.isPending ? (
            <Pending label="Loading database overview…" />
          ) : databasesQuery.error ? (
            <ErrorCard
              message={databasesQuery.error.message}
              onRetry={() => void databasesQuery.refetch()}
            />
          ) : (
            <ErrorCard
              message={`Database "${selection.database}" is not visible to this user.`}
              onRetry={refresh}
            />
          )}
        </div>
      </section>
    </main>
  );
}
