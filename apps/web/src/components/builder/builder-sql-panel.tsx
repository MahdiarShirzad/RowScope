"use client";

import type { VisualQueryExecuteResponse, VisualScalar } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import { Check, Copy, ExternalLink, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { SqlResults } from "@/components/sql/sql-results";
import { copyText, type SqlUiError } from "@/lib/sql";

export type BuilderSqlTab = "sql" | "results";

function parameterText(value: VisualScalar): string {
  if (typeof value === "string") {
    const text = value.length > 120 ? `${value.slice(0, 117)}…` : value;

    return `'${text.replaceAll("'", "''")}'`;
  }

  return String(value);
}

export function BuilderSqlPanel({
  tab,
  onTabChange,
  sql,
  parameters,
  generationError,
  response,
  executionError,
  database,
  onClearResults,
  onOpenSql,
  onNotice,
}: {
  tab: BuilderSqlTab;
  onTabChange: (tab: BuilderSqlTab) => void;
  sql: string;
  parameters: VisualScalar[];
  generationError: string | null;
  response: VisualQueryExecuteResponse | null;
  executionError: SqlUiError | null;
  database: string;
  onClearResults: () => void;
  onOpenSql: () => void;
  onNotice: (message: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const resultCount = response?.execution.returnedRows ?? 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="bg-card flex h-8 shrink-0 items-center gap-1 border-b px-2">
        <div role="tablist" aria-label="SQL and results" className="flex items-center gap-0.5">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "sql"}
            onClick={() => onTabChange("sql")}
            className={cn(
              "focus-visible:ring-ring -mb-px border-b-2 px-2 py-1.5 text-[11px] font-medium focus-visible:ring-2 focus-visible:outline-none",
              tab === "sql"
                ? "border-foreground text-foreground"
                : "text-muted-foreground hover:text-foreground border-transparent",
            )}
          >
            SQL
            {parameters.length > 0 ? (
              <span className="bg-secondary ml-1 rounded px-1 font-mono text-[9px]">
                {parameters.length} param{parameters.length === 1 ? "" : "s"}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "results"}
            onClick={() => onTabChange("results")}
            className={cn(
              "focus-visible:ring-ring -mb-px border-b-2 px-2 py-1.5 text-[11px] font-medium focus-visible:ring-2 focus-visible:outline-none",
              tab === "results"
                ? "border-foreground text-foreground"
                : "text-muted-foreground hover:text-foreground border-transparent",
            )}
          >
            Results
            {resultCount > 0 || executionError ? (
              <Badge
                variant={executionError ? "destructive" : "secondary"}
                className="ml-1 text-[9px]"
              >
                {executionError ? "!" : resultCount}
              </Badge>
            ) : null}
          </button>
        </div>

        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 text-[10px]"
            aria-label="Copy generated SQL"
            disabled={!sql}
            onClick={async () => {
              try {
                await copyText(sql);
                setCopied(true);
                onNotice("Generated SQL copied.");
                window.setTimeout(() => setCopied(false), 1500);
              } catch {
                onNotice("The SQL could not be copied.");
              }
            }}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            Copy
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 text-[10px]"
            aria-label="Open generated SQL in SQL workspace"
            disabled={!sql}
            onClick={onOpenSql}
          >
            <ExternalLink aria-hidden="true" />
            Open in SQL
          </Button>
        </div>
      </div>

      {tab === "sql" ? (
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto]">
          <div className="min-h-0 overflow-auto">
            {generationError ? (
              <p role="alert" className="text-destructive flex items-start gap-1.5 p-3 text-xs">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {generationError}
              </p>
            ) : (
              <pre
                data-testid="builder-sql-preview"
                aria-label="Generated SQL"
                className="text-foreground min-h-full p-3 font-mono text-[11px] leading-relaxed whitespace-pre"
              >
                {sql}
              </pre>
            )}
          </div>

          <div className="border-border max-h-36 shrink-0 overflow-auto border-t px-3 py-2">
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground text-[9px] font-medium tracking-wide uppercase">
                Bound parameters
              </span>
              <span className="text-muted-foreground font-mono text-[9px]">
                {parameters.length}
              </span>
            </div>
            {parameters.length === 0 ? (
              <p className="text-muted-foreground mt-1 text-[10px]">
                This query has no values. Filters and HAVING values appear here.
              </p>
            ) : (
              <ol className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                {parameters.map((value, index) => (
                  <li key={index} className="flex items-center gap-1 font-mono text-[10px]">
                    <span className="text-muted-foreground">${index + 1}</span>
                    <code className="bg-secondary rounded px-1 py-0.5 break-all">
                      {parameterText(value)}
                    </code>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden">
          <SqlResults
            response={response?.execution ?? null}
            error={executionError}
            sql={response?.sql ?? sql}
            database={database}
            onClear={onClearResults}
            onNotice={onNotice}
            emptyTitle="No query results yet"
            emptyMessage="Run the visual query to see rows in the shared results grid."
          />
        </div>
      )}
    </div>
  );
}
