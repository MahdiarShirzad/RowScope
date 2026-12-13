"use client";

import type {
  ConstraintInfo,
  ForeignKeyInfo,
  IndexInfo,
  RelationColumn,
  RelationStructure,
} from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import {
  ArrowUpRight,
  FileCode2,
  KeyRound,
  Loader2,
  RefreshCw,
  Table2,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";

import { formatBytes, formatEstimatedRows, relationKindLabel } from "@/lib/explorer";

type TabKey = "columns" | "indexes" | "constraints" | "relationships";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "columns", label: "Columns" },
  { key: "indexes", label: "Indexes" },
  { key: "constraints", label: "Constraints" },
  { key: "relationships", label: "Relationships" },
];

function EmptyState({ children }: { children: string }) {
  return (
    <p className="text-muted-foreground rounded-md border border-dashed px-3 py-6 text-center text-xs">
      {children}
    </p>
  );
}

function SectionHeader({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
      <p className="text-muted-foreground text-[11px]">{hint}</p>
    </div>
  );
}

function ColumnTable({ columns }: { columns: RelationColumn[] }) {
  if (columns.length === 0) {
    return <EmptyState>This relation has no columns.</EmptyState>;
  }

  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-secondary/60 text-muted-foreground text-left text-[11px] tracking-wide uppercase">
            <th scope="col" className="w-10 px-2 py-1.5 text-right font-medium">
              #
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Name
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Type
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Null
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Default
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Extra
            </th>
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {columns.map((column) => {
            const userType = column.typeSchema !== "pg_catalog";

            return (
              <tr key={column.name} className="align-top">
                <td className="text-muted-foreground px-2 py-1.5 text-right font-mono text-[11px] tabular-nums">
                  {column.ordinalPosition}
                </td>
                <td className="px-3 py-1.5">
                  <span className="flex items-center gap-1.5 font-mono text-[13px]">
                    {column.name}
                    {column.isPrimaryKey ? (
                      <KeyRound
                        className="text-muted-foreground size-3 shrink-0"
                        aria-label="Primary key column"
                      />
                    ) : null}
                  </span>
                </td>
                <td className="px-3 py-1.5">
                  <span className="block font-mono text-[12px]" title={column.underlyingType}>
                    {column.dataType}
                  </span>
                  {userType ? (
                    <span className="text-muted-foreground block font-mono text-[10px]">
                      {column.typeKind} · {column.typeSchema}
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-1.5 text-xs">
                  {column.nullable ? (
                    <span className="text-muted-foreground">yes</span>
                  ) : (
                    <span className="font-medium">no</span>
                  )}
                </td>
                <td className="max-w-64 px-3 py-1.5">
                  {column.defaultValue ? (
                    <code className="text-muted-foreground block break-all font-mono text-[11px]">
                      {column.defaultValue}
                    </code>
                  ) : (
                    <span className="text-muted-foreground text-xs">—</span>
                  )}
                </td>
                <td className="px-3 py-1.5">
                  <span className="flex flex-wrap gap-1">
                    {column.isIdentity ? (
                      <Badge variant="secondary">
                        identity ({column.identityGeneration ?? "always"})
                      </Badge>
                    ) : null}
                    {column.isGenerated ? (
                      <Badge variant="secondary">
                        generated ({column.generatedKind ?? "stored"})
                      </Badge>
                    ) : null}
                    {column.isArray ? <Badge variant="outline">array</Badge> : null}
                    {!column.isIdentity && !column.isGenerated && !column.isArray ? (
                      <span className="text-muted-foreground text-xs">—</span>
                    ) : null}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function IndexesTable({
  indexes,
  kind,
}: {
  indexes: IndexInfo[];
  kind: RelationStructure["kind"];
}) {
  if (indexes.length === 0) {
    return (
      <EmptyState>
        {kind === "view"
          ? "Views do not have indexes of their own."
          : "This relation has no indexes."}
      </EmptyState>
    );
  }

  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-secondary/60 text-muted-foreground text-left text-[11px] tracking-wide uppercase">
            <th scope="col" className="px-3 py-1.5 font-medium">
              Index
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Keys
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Method
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Include
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Predicate
            </th>
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {indexes.map((index) => (
            <tr key={index.name} className="align-top">
              <td className="px-3 py-1.5">
                <span className="block font-mono text-[12px]">{index.name}</span>
                <span className="mt-1 flex flex-wrap gap-1">
                  {index.primary ? <Badge>primary</Badge> : null}
                  {index.unique ? <Badge variant="secondary">unique</Badge> : null}
                  {index.predicate ? <Badge variant="outline">partial</Badge> : null}
                  {index.columns.some((column) => column.expression) ? (
                    <Badge variant="outline">expression</Badge>
                  ) : null}
                </span>
              </td>
              <td className="px-3 py-1.5">
                <span className="flex flex-wrap items-center gap-1">
                  {index.columns.length === 0 ? (
                    <span className="text-muted-foreground text-xs">—</span>
                  ) : null}
                  {index.columns.map((column) => (
                    <code
                      key={`${column.ordinalPosition}-${column.name ?? column.expression}`}
                      className={cn(
                        "rounded border px-1 font-mono text-[11px]",
                        column.expression ? "text-muted-foreground" : "",
                      )}
                      title={column.expression ? "Index expression" : "Index column"}
                    >
                      {column.name ?? column.expression}
                    </code>
                  ))}
                </span>
              </td>
              <td className="text-muted-foreground px-3 py-1.5 font-mono text-[11px]">
                {index.method}
              </td>
              <td className="px-3 py-1.5">
                {index.includedColumns.length > 0 ? (
                  <span className="font-mono text-[11px]">{index.includedColumns.join(", ")}</span>
                ) : (
                  <span className="text-muted-foreground text-xs">—</span>
                )}
              </td>
              <td className="max-w-64 px-3 py-1.5">
                {index.predicate ? (
                  <code className="block break-all font-mono text-[11px]">{index.predicate}</code>
                ) : (
                  <span className="text-muted-foreground text-xs">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function constraintTone(type: ConstraintInfo["type"]) {
  switch (type) {
    case "primary_key":
      return "default" as const;
    case "foreign_key":
      return "accent" as const;
    case "unique":
      return "secondary" as const;
    default:
      return "outline" as const;
  }
}

function ConstraintsTable({ constraints }: { constraints: ConstraintInfo[] }) {
  if (constraints.length === 0) {
    return <EmptyState>This relation has no constraints.</EmptyState>;
  }

  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-secondary/60 text-muted-foreground text-left text-[11px] tracking-wide uppercase">
            <th scope="col" className="px-3 py-1.5 font-medium">
              Constraint
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Type
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Columns
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Definition
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Flags
            </th>
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {constraints.map((constraint) => (
            <tr key={constraint.name} className="align-top">
              <td className="px-3 py-1.5 font-mono text-[12px]">{constraint.name}</td>
              <td className="px-3 py-1.5">
                <Badge variant={constraintTone(constraint.type)}>
                  {constraint.type.replace(/_/g, " ")}
                </Badge>
              </td>
              <td className="px-3 py-1.5">
                {constraint.columns.length > 0 ? (
                  <span className="font-mono text-[11px]">{constraint.columns.join(", ")}</span>
                ) : (
                  <span className="text-muted-foreground text-xs">—</span>
                )}
              </td>
              <td className="max-w-80 px-3 py-1.5">
                <code className="block break-all font-mono text-[11px]">
                  {constraint.definition}
                </code>
              </td>
              <td className="px-3 py-1.5">
                <span className="flex flex-wrap gap-1">
                  {constraint.deferrable ? (
                    <Badge variant="outline">
                      deferrable{constraint.initiallyDeferred ? " (initially)" : ""}
                    </Badge>
                  ) : null}
                  {!constraint.validated ? (
                    <Badge variant="destructive">not validated</Badge>
                  ) : null}
                  {constraint.referencedRelation ? (
                    <Badge variant="outline">
                      → {constraint.referencedSchema}.{constraint.referencedRelation}
                    </Badge>
                  ) : null}
                  {!constraint.deferrable &&
                  constraint.validated &&
                  !constraint.referencedRelation ? (
                    <span className="text-muted-foreground text-xs">—</span>
                  ) : null}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RelationshipsTable({
  foreignKeys,
  onOpenRelation,
}: {
  foreignKeys: ForeignKeyInfo[];
  onOpenRelation: (schema: string, relation: string) => void;
}) {
  if (foreignKeys.length === 0) {
    return <EmptyState>This relation has no foreign keys.</EmptyState>;
  }

  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-secondary/60 text-muted-foreground text-left text-[11px] tracking-wide uppercase">
            <th scope="col" className="px-3 py-1.5 font-medium">
              Constraint
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Columns
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              References
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              On update
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              On delete
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              Matching
            </th>
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {foreignKeys.map((foreignKey) => (
            <tr key={foreignKey.name} className="align-top">
              <td className="px-3 py-1.5">
                <span className="block font-mono text-[12px]">{foreignKey.name}</span>
                {foreignKey.deferrable ? (
                  <span className="text-muted-foreground text-[10px]">
                    deferrable{foreignKey.initiallyDeferred ? ", initially deferred" : ""}
                  </span>
                ) : null}
              </td>
              <td className="px-3 py-1.5 font-mono text-[11px]">
                {foreignKey.sourceColumns.join(", ")}
              </td>
              <td className="px-3 py-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-1.5 font-mono text-[11px]"
                  onClick={() =>
                    onOpenRelation(foreignKey.referencedSchema, foreignKey.referencedRelation)
                  }
                >
                  {foreignKey.referencedSchema}.{foreignKey.referencedRelation}
                  <ArrowUpRight aria-hidden="true" />
                </Button>
                <span className="text-muted-foreground block font-mono text-[10px]">
                  {foreignKey.referencedColumns.join(", ")}
                </span>
              </td>
              <td className="text-muted-foreground px-3 py-1.5 text-xs whitespace-nowrap">
                {foreignKey.onUpdate.replace(/_/g, " ")}
              </td>
              <td className="text-muted-foreground px-3 py-1.5 text-xs whitespace-nowrap">
                {foreignKey.onDelete.replace(/_/g, " ")}
              </td>
              <td className="text-muted-foreground px-3 py-1.5 text-xs">{foreignKey.matchType}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RelationStructureView({
  structure,
  onOpenRelation,
  onRefresh,
  refreshing,
}: {
  structure: RelationStructure;
  onOpenRelation: (schema: string, relation: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const [tab, setTab] = useState<TabKey>("columns");
  const isView = structure.kind === "view" || structure.kind === "materialized_view";
  const counts: Record<TabKey, number> = {
    columns: structure.columns.length,
    indexes: structure.indexes.length,
    constraints: structure.constraints.length,
    relationships: structure.foreignKeys.length,
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {isView ? (
              <FileCode2 className="text-muted-foreground size-4" aria-hidden="true" />
            ) : (
              <Table2 className="text-muted-foreground size-4" aria-hidden="true" />
            )}
            <h1 className="truncate font-mono text-base font-semibold tracking-tight">
              {structure.schema}.{structure.name}
            </h1>
            <Badge variant="outline">{relationKindLabel(structure.kind)}</Badge>
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            owner {structure.owner} · {formatEstimatedRows(structure.estimatedRows)} rows estimated
            · {formatBytes(structure.totalSizeBytes)}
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

      {structure.comment ? (
        <p className="text-muted-foreground rounded-md border px-3 py-2 text-xs leading-relaxed">
          {structure.comment}
        </p>
      ) : null}

      {structure.viewDefinition ? (
        <details className="rounded-md border px-3 py-2">
          <summary className="text-muted-foreground cursor-pointer text-xs font-medium select-none">
            View definition
          </summary>
          <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed">
            {structure.viewDefinition}
          </pre>
        </details>
      ) : null}

      <div
        role="tablist"
        aria-label="Relation structure"
        className="border-border flex flex-wrap gap-1 border-b"
      >
        {TABS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            role="tab"
            aria-selected={tab === entry.key}
            onClick={() => setTab(entry.key)}
            className={cn(
              "focus-visible:ring-ring -mb-px flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none",
              tab === entry.key
                ? "border-foreground text-foreground"
                : "text-muted-foreground hover:text-foreground border-transparent",
            )}
          >
            {entry.label}
            <span className="text-muted-foreground text-[10px] tabular-nums">
              {counts[entry.key]}
            </span>
          </button>
        ))}
      </div>

      {tab === "columns" ? (
        <section>
          <SectionHeader
            title="Columns"
            hint="Display types come from format_type; types from user schemas are marked."
          />
          <ColumnTable columns={structure.columns} />
        </section>
      ) : null}

      {tab === "indexes" ? (
        <section>
          <SectionHeader
            title="Indexes"
            hint="Expression keys are shown as expressions, not as ordinary columns."
          />
          <IndexesTable indexes={structure.indexes} kind={structure.kind} />
        </section>
      ) : null}

      {tab === "constraints" ? (
        <section>
          <SectionHeader
            title="Constraints"
            hint="Definitions are generated by PostgreSQL with pg_get_constraintdef."
          />
          <ConstraintsTable constraints={structure.constraints} />
        </section>
      ) : null}

      {tab === "relationships" ? (
        <section>
          <SectionHeader
            title="Relationships"
            hint="Outgoing foreign keys. Open a referenced relation to navigate."
          />
          <RelationshipsTable foreignKeys={structure.foreignKeys} onOpenRelation={onOpenRelation} />
        </section>
      ) : null}

      {structure.kind === "foreign_table" ? (
        <p className="text-muted-foreground flex items-start gap-1.5 text-[11px]">
          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          This is a foreign table. Its data lives on an external server; only metadata is shown
          here.
        </p>
      ) : null}
    </div>
  );
}
