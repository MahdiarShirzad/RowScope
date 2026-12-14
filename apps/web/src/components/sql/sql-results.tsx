"use client";

import type { DataCellValue, SqlExecutionResponse, SqlResultSet } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import { Check, Columns3, Copy, Download, TriangleAlert, X } from "lucide-react";
import { useState } from "react";

import {
  copyText,
  csvFilename,
  downloadCsv,
  formatDuration,
  fullSqlCellText,
  lineAndColumn,
  resultSetToCsv,
  sqlCellText,
  type SqlUiError,
} from "@/lib/sql";

const NUMERIC_TYPES = new Set([
  "smallint",
  "integer",
  "bigint",
  "numeric",
  "real",
  "double precision",
  "money",
  "oid",
]);

function isNumeric(dataType: string | null): boolean {
  return dataType !== null && NUMERIC_TYPES.has(dataType);
}

function isStructured(value: DataCellValue): boolean {
  return value !== null && typeof value === "object";
}

function CellText({ value, dataType }: { value: DataCellValue; dataType: string | null }) {
  if (value === null) {
    return (
      <span className="text-muted-foreground bg-secondary/80 rounded px-1 text-[10px] italic">
        NULL
      </span>
    );
  }

  if (isStructured(value)) {
    return (
      <span className="block truncate font-mono text-[11px]" title={sqlCellText(value, dataType)}>
        {sqlCellText(value, dataType)}
      </span>
    );
  }

  const text = sqlCellText(value, dataType);

  return (
    <span
      className={cn(
        "block truncate",
        isNumeric(dataType) ? "text-right font-mono tabular-nums" : "",
        dataType === "boolean" ? "font-mono" : "",
      )}
      title={text.length > 48 ? text : undefined}
    >
      {text}
    </span>
  );
}

function ResultSetTable({
  set,
  database,
  index,
  onNotice,
}: {
  set: SqlResultSet;
  database: string;
  index: number;
  onNotice: (message: string) => void;
}) {
  const [widths, setWidths] = useState<number[]>(() => set.columns.map(() => 180));
  const [hidden, setHidden] = useState<Set<number>>(() => new Set());
  const [inspected, setInspected] = useState<{
    column: string;
    dataType: string | null;
    value: DataCellValue;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const visible = set.columns
    .map((column, columnIndex) => ({ column, columnIndex }))
    .filter(({ columnIndex }) => !hidden.has(columnIndex));
  const totalWidth = visible.reduce(
    (total, { columnIndex }) => total + (widths[columnIndex] ?? 180),
    48 + 88,
  );

  const copy = async (label: string, text: string) => {
    try {
      await copyText(text);
      setCopied(label);
      onNotice(`${label} copied.`);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      onNotice("The value could not be copied.");
    }
  };

  const toggleColumn = (columnIndex: number) => {
    setHidden((current) => {
      const next = new Set(current);

      if (next.has(columnIndex)) {
        next.delete(columnIndex);
      } else if (next.size < set.columns.length - 1) {
        next.add(columnIndex);
      }

      return next;
    });
  };

  const resize = (columnIndex: number, event: React.MouseEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = widths[columnIndex] ?? 180;
    const move = (moveEvent: MouseEvent) => {
      const next = Math.max(80, startWidth + moveEvent.clientX - startX);
      setWidths((current) => current.map((width, at) => (at === columnIndex ? next : width)));
    };
    const stop = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", stop);
    };

    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", stop);
  };

  const rowText = (row: DataCellValue[]) =>
    row
      .map((value, columnIndex) =>
        sqlCellText(value, set.columns[columnIndex]?.dataType ?? null).replaceAll("\t", " "),
      )
      .join("\t");

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="bg-card flex flex-wrap items-center gap-2 border-b px-2 py-1.5">
        <Badge variant="outline" className="font-mono text-[10px]">
          {set.command}
        </Badge>
        <span className="text-muted-foreground text-[11px]">
          {set.returnedRows === 1 ? "1 row" : `${set.returnedRows} rows`}
          {set.affectedRows !== null && set.columns.length === 0
            ? ` · ${set.affectedRows} affected`
            : ""}
        </span>
        {set.truncated ? (
          <span className="text-destructive text-[11px]">cut at row limit</span>
        ) : null}

        <details className="relative ml-auto">
          <summary className="border-border bg-card hover:bg-secondary flex h-6 cursor-pointer list-none items-center gap-1 rounded-md border px-2 text-[11px] select-none">
            <Columns3 className="size-3" aria-hidden="true" />
            Columns {visible.length}/{set.columns.length}
          </summary>
          <div className="bg-card absolute right-0 z-30 mt-1 flex w-64 flex-col rounded-md border p-2 shadow-lg">
            <div className="flex max-h-60 flex-col gap-1 overflow-y-auto">
              {set.columns.map((column, columnIndex) => (
                <label
                  key={`${column.name}-${columnIndex}`}
                  className="flex items-center gap-1.5 text-xs"
                >
                  <input
                    type="checkbox"
                    aria-label={`Show SQL column ${column.name}`}
                    checked={!hidden.has(columnIndex)}
                    onChange={() => toggleColumn(columnIndex)}
                    className="accent-primary size-3"
                  />
                  <span className="truncate font-mono">{column.name}</span>
                  <span className="text-muted-foreground ml-auto truncate text-[10px]">
                    {column.dataType ?? `oid ${column.dataTypeId}`}
                  </span>
                </label>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-1"
              onClick={() => {
                setHidden(new Set());
                setWidths(set.columns.map(() => 180));
              }}
            >
              Show all and reset widths
            </Button>
          </div>
        </details>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-6"
          disabled={set.columns.length === 0}
          onClick={() => {
            downloadCsv(csvFilename(database, index), resultSetToCsv(set));
            onNotice("CSV export started.");
          }}
          title="Download every column as CSV"
        >
          <Download aria-hidden="true" />
          CSV
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {set.columns.length === 0 ? (
          <p className="text-muted-foreground px-3 py-4 text-xs">
            {set.command} completed
            {set.affectedRows !== null
              ? ` · ${set.affectedRows} ${set.affectedRows === 1 ? "row" : "rows"} affected`
              : ""}
            . No columns were returned.
          </p>
        ) : (
          <table
            className="border-collapse text-xs"
            style={{ width: totalWidth, tableLayout: "fixed" }}
          >
            <thead className="bg-secondary/95 sticky top-0 z-10">
              <tr className="text-muted-foreground text-left text-[10px] tracking-wide uppercase">
                <th scope="col" className="w-12 px-2 py-1.5 text-right font-medium">
                  #
                </th>
                {visible.map(({ column, columnIndex }) => (
                  <th
                    key={`${column.name}-${columnIndex}`}
                    scope="col"
                    className="relative px-2 py-1 align-bottom font-medium"
                    style={{ width: widths[columnIndex] ?? 180 }}
                  >
                    <span className="block truncate normal-case" title={column.name}>
                      {column.name}
                    </span>
                    <span className="text-muted-foreground block truncate text-[9px] font-normal normal-case">
                      {column.dataType ?? `oid ${column.dataTypeId}`}
                    </span>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`Resize column ${column.name}`}
                      onMouseDown={(event) => resize(columnIndex, event)}
                      className="hover:bg-accent absolute top-0 right-0 h-full w-1.5 cursor-col-resize"
                    />
                  </th>
                ))}
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Copy
                </th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {set.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={visible.length + 2}
                    className="text-muted-foreground px-3 py-4 text-xs"
                  >
                    0 rows returned.
                  </td>
                </tr>
              ) : (
                set.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="hover:bg-secondary/40">
                    <th
                      scope="row"
                      className="bg-card text-muted-foreground sticky left-0 z-[5] px-2 py-1.5 text-right font-mono text-[10px] font-normal tabular-nums"
                    >
                      {rowIndex + 1}
                    </th>
                    {visible.map(({ column, columnIndex }) => {
                      const value = row[columnIndex] ?? null;
                      const copyLabel = `Copy ${column.name} row ${rowIndex + 1}`;

                      return (
                        <td
                          key={`${column.name}-${columnIndex}`}
                          className="group/cell relative max-w-96 px-2 py-1.5 align-middle"
                        >
                          <div className="flex min-w-0 items-center gap-1 pr-5">
                            <button
                              type="button"
                              onClick={() =>
                                setInspected({
                                  column: column.name,
                                  dataType: column.dataType,
                                  value,
                                })
                              }
                              className="focus-visible:ring-ring min-w-0 flex-1 rounded-sm text-left focus-visible:ring-2 focus-visible:outline-none"
                              title="Inspect full value"
                            >
                              <CellText value={value} dataType={column.dataType} />
                            </button>
                            <button
                              type="button"
                              aria-label={copyLabel}
                              title="Copy cell"
                              onClick={() =>
                                void copy(
                                  "Cell",
                                  sqlCellText(value, column.dataType).replaceAll("\t", " "),
                                )
                              }
                              className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1 -translate-y-1/2 opacity-0 group-hover/cell:opacity-100 focus:opacity-100"
                            >
                              {copied === "Cell" ? (
                                <Check className="size-3" aria-hidden="true" />
                              ) : (
                                <Copy className="size-3" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </td>
                      );
                    })}
                    <td className="px-2 py-1 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        aria-label={`Copy row ${rowIndex + 1}`}
                        title="Copy row"
                        onClick={() => void copy("Row", rowText(row))}
                      >
                        <Copy aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {inspected ? (
        <aside
          aria-label="SQL value inspector"
          className="bg-card absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-l shadow-xl"
        >
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
            <div className="min-w-0">
              <p className="truncate font-mono text-xs font-medium">{inspected.column}</p>
              <p className="text-muted-foreground text-[10px]">
                {inspected.dataType ?? "unknown type"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6"
                aria-label="Copy inspected value"
                onClick={() =>
                  void copy("Value", fullSqlCellText(inspected.value, inspected.dataType))
                }
              >
                <Copy aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6"
                aria-label="Close value inspector"
                onClick={() => setInspected(null)}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          </div>
          <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11px] break-all whitespace-pre-wrap">
            {fullSqlCellText(inspected.value, inspected.dataType)}
          </pre>
        </aside>
      ) : null}
    </div>
  );
}

export function SqlResults({
  response,
  error,
  sql,
  database,
  onClear,
  onNotice,
  emptyTitle = "No results yet",
  emptyMessage = "Write a statement and run it. Selected SQL runs alone; with no selection, the whole editor runs. Results stay here when you switch tabs.",
}: {
  response: SqlExecutionResponse | null;
  error: SqlUiError | null;
  sql: string;
  database: string;
  onClear: () => void;
  onNotice: (message: string) => void;
  emptyTitle?: string;
  emptyMessage?: string;
}) {
  const [selected, setSelected] = useState(0);

  if (error) {
    const position = error.position !== undefined ? lineAndColumn(sql, error.position) : null;

    return (
      <div role="alert" className="flex flex-col gap-2 p-3 text-xs">
        <p className="text-destructive flex items-start gap-2">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{error.message}</span>
        </p>
        <p className="text-muted-foreground">
          {error.code ? `SQLSTATE ${error.code}` : "The statement did not complete."}
          {position
            ? ` · position ${error.position} (line ${position.line}, column ${position.column})`
            : ""}
        </p>
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={onClear}>
            Clear error
          </Button>
        </div>
      </div>
    );
  }

  if (!response) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 p-8 text-center">
        <p className="text-sm font-medium">{emptyTitle}</p>
        <p className="text-muted-foreground max-w-sm text-xs">{emptyMessage}</p>
      </div>
    );
  }

  const activeIndex = Math.min(selected, Math.max(0, response.results.length - 1));
  const active = response.results[activeIndex];
  const truncated = response.truncated;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="bg-card flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-[11px]">
        <Badge variant={response.status === "cancelled" ? "secondary" : "outline"}>
          {response.status === "cancelled" ? "Cancelled" : "Success"}
        </Badge>
        <span className="text-muted-foreground">{formatDuration(response.durationMs)}</span>
        <span className="text-muted-foreground">
          {response.returnedRows === 1 ? "1 row" : `${response.returnedRows} rows`}
        </span>
        {response.results.length > 1 ? (
          <span className="text-muted-foreground">{response.results.length} result sets</span>
        ) : null}
        <Button type="button" variant="ghost" size="sm" className="ml-auto h-6" onClick={onClear}>
          Clear
        </Button>
      </div>

      {response.status === "cancelled" ? (
        <p className="text-muted-foreground border-b px-3 py-2 text-xs">
          The statement was cancelled. PostgreSQL may have completed part of a multi-statement
          script before it stopped.
        </p>
      ) : null}

      {truncated ? (
        <p className="text-destructive flex items-start gap-1.5 border-b px-3 py-2 text-[11px]">
          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          Rows were cut at the configured limit. PostgreSQL still sent the full result to the API.
        </p>
      ) : null}

      {response.transactionRolledBack ? (
        <p className="text-muted-foreground flex items-start gap-1.5 border-b px-3 py-2 text-[11px]">
          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          This script left a transaction open. RowScope rolled it back before it returned the client
          to the pool.
        </p>
      ) : null}

      {response.results.length > 1 ? (
        <div
          role="tablist"
          aria-label="SQL result sets"
          className="bg-card flex shrink-0 gap-1 overflow-x-auto border-b px-2"
        >
          {response.results.map((set, index) => (
            <button
              key={index}
              type="button"
              role="tab"
              aria-selected={index === activeIndex}
              onClick={() => setSelected(index)}
              className={cn(
                "focus-visible:ring-ring -mb-px border-b-2 px-2 py-1.5 text-[11px] whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none",
                index === activeIndex
                  ? "border-foreground text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {index + 1}. {set.command || "Result"}
              {set.returnedRows > 0 ? ` · ${set.returnedRows}` : ""}
            </button>
          ))}
        </div>
      ) : null}

      {active ? (
        <ResultSetTable
          key={activeIndex}
          set={active}
          database={database}
          index={activeIndex}
          onNotice={onNotice}
        />
      ) : (
        <p className="text-muted-foreground p-4 text-xs">
          {response.status === "cancelled"
            ? "No result sets were returned."
            : "The statement completed without a result set."}
        </p>
      )}

      {response.status === "success" ? (
        <span className="sr-only">
          {response.results.length === 0 ? "Statement completed." : "Results are ready."}
        </span>
      ) : null}
    </div>
  );
}
