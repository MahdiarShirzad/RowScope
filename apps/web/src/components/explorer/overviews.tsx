"use client";

import type { DatabaseInfo, RelationSummary, SchemaInfo } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import { Database, Folder, Loader2, RefreshCw, TriangleAlert } from "lucide-react";

import { formatBytes, formatEstimatedRows, relationKindLabel } from "@/lib/explorer";

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-[11px] tracking-wide uppercase">{label}</dt>
      <dd className="truncate text-sm">{value}</dd>
    </div>
  );
}

export function DatabaseOverview({
  database,
  schemas,
  schemasPending,
  schemasError,
  includeSystem,
  onToggleSystemSchemas,
  onSelectSchema,
  onRefresh,
  refreshing,
}: {
  database: DatabaseInfo;
  schemas: SchemaInfo[];
  schemasPending: boolean;
  schemasError: Error | null;
  includeSystem: boolean;
  onToggleSystemSchemas: (value: boolean) => void;
  onSelectSchema: (schema: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Database className="text-muted-foreground size-4" aria-hidden="true" />
            <h1 className="truncate text-base font-semibold tracking-tight">{database.name}</h1>
            {database.isSystem ? <Badge variant="outline">System database</Badge> : null}
            {database.isTemplate ? <Badge variant="outline">Template</Badge> : null}
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            Database overview from PostgreSQL system catalogs.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw aria-hidden="true" />
          )}
          Refresh
        </Button>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-md border p-4 sm:grid-cols-3">
        <Metric label="Owner" value={database.owner} />
        <Metric label="Encoding" value={database.encoding} />
        <Metric label="Collation" value={database.collation} />
        <Metric label="Size" value={formatBytes(database.sizeBytes)} />
        <Metric
          label="Connections"
          value={database.allowConnections ? "Allowed" : "Not allowed"}
        />
        <Metric label="Connect permission" value={database.canConnect ? "Granted" : "Denied"} />
      </dl>

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight">Schemas</h2>
          <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={includeSystem}
              onChange={(event) => onToggleSystemSchemas(event.target.checked)}
              className="accent-primary size-3"
            />
            Show system schemas
          </label>
        </div>

        {schemasPending ? (
          <p
            role="status"
            className="text-muted-foreground flex items-center gap-1.5 px-1 py-4 text-xs"
          >
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            Loading schemas…
          </p>
        ) : schemasError ? (
          <div
            role="alert"
            className="border-destructive/30 bg-destructive/5 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-xs"
          >
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{schemasError.message}</span>
          </div>
        ) : schemas.length === 0 ? (
          <p className="text-muted-foreground rounded-md border border-dashed px-3 py-4 text-xs">
            No schemas are visible to this user.
          </p>
        ) : (
          <ul className="divide-border divide-y rounded-md border">
            {schemas.map((schema) => (
              <li key={schema.name}>
                <button
                  type="button"
                  onClick={() => onSelectSchema(schema.name)}
                  className={cn(
                    "hover:bg-secondary focus-visible:ring-ring flex w-full items-center gap-2 px-3 py-2 text-left text-sm focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset",
                  )}
                >
                  <Folder className="text-muted-foreground size-3.5" aria-hidden="true" />
                  <span className="truncate">{schema.name}</span>
                  {schema.isSystem ? <Badge variant="outline">System</Badge> : null}
                  <span className="text-muted-foreground ml-auto truncate text-xs">
                    owner {schema.owner}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function countByKind(relations: RelationSummary[]) {
  const total = relations.length;
  const views = relations.filter((relation) => relation.kind === "view").length;
  const materialized = relations.filter(
    (relation) => relation.kind === "materialized_view",
  ).length;
  const tables = total - views - materialized;

  return { total, tables, views, materialized };
}

export function SchemaOverview({
  database,
  schema,
  relations,
  onSelectRelation,
  onRefresh,
  refreshing,
}: {
  database: string;
  schema: string;
  relations: RelationSummary[];
  onSelectRelation: (schema: string, relation: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const counts = countByKind(relations);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold tracking-tight">
            Schema <span className="font-mono">{schema}</span>
          </h1>
          <p className="text-muted-foreground mt-1 text-xs">
            {counts.total} relations · {counts.tables} tables · {counts.views} views ·{" "}
            {counts.materialized} materialized views
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw aria-hidden="true" />
          )}
          Refresh
        </Button>
      </div>

      {relations.length === 0 ? (
        <p className="text-muted-foreground rounded-md border border-dashed px-3 py-6 text-center text-xs">
          This schema has no tables, views, or foreign tables visible to this user.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Relations in {database}.{schema}</caption>
            <thead>
              <tr className="bg-secondary/60 text-muted-foreground text-left text-[11px] tracking-wide uppercase">
                <th scope="col" className="px-3 py-1.5 font-medium">
                  Name
                </th>
                <th scope="col" className="px-3 py-1.5 font-medium">
                  Type
                </th>
                <th scope="col" className="px-3 py-1.5 font-medium">
                  Owner
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">
                  Est. rows
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">
                  Size
                </th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {relations.map((relation) => (
                <tr key={relation.name} className="hover:bg-secondary/50">
                  <td className="px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectRelation(relation.schema, relation.name)}
                      className="focus-visible:ring-ring truncate rounded-sm font-mono text-[13px] focus-visible:ring-2 focus-visible:outline-none"
                    >
                      {relation.name}
                    </button>
                  </td>
                  <td className="text-muted-foreground px-3 py-1.5 text-xs whitespace-nowrap">
                    {relationKindLabel(relation.kind)}
                  </td>
                  <td className="text-muted-foreground max-w-40 truncate px-3 py-1.5 text-xs">
                    {relation.owner}
                  </td>
                  <td
                    className="text-muted-foreground px-3 py-1.5 text-right text-xs tabular-nums"
                    title="Planner estimate from pg_class.reltuples, not an exact count"
                  >
                    {formatEstimatedRows(relation.estimatedRows)}
                  </td>
                  <td className="text-muted-foreground px-3 py-1.5 text-right text-xs tabular-nums">
                    {formatBytes(relation.totalSizeBytes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
