"use client";

import type { DataCellValue, RelationColumn } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { columnCategory } from "@rowscope/shared-types";
import { X } from "lucide-react";

import { fullCellText, isByteaCell } from "./cell-value";

export function RowInspector({
  rowNumber,
  columns,
  values,
  onClose,
}: {
  rowNumber: number;
  columns: RelationColumn[];
  values: Record<string, DataCellValue>;
  onClose: () => void;
}) {
  return (
    <aside
      aria-label={`Row ${rowNumber} inspector`}
      className="bg-card absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-l shadow-xl md:static md:shadow-none"
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight">Row {rowNumber}</h2>
          <Badge variant="outline">{columns.length} columns</Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6"
          aria-label="Close row inspector"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <dl className="divide-border divide-y">
          {columns.map((column) => {
            const value = values[column.name] ?? null;
            const category = columnCategory(column);
            const text = fullCellText(value);

            return (
              <div key={column.name} className="px-3 py-2">
                <dt className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-mono text-[12px] font-medium">{column.name}</span>
                  <span className="text-muted-foreground font-mono text-[10px]">
                    {column.dataType}
                    {column.nullable ? " null" : " not null"}
                  </span>
                </dt>
                <dd className="mt-1">
                  {value === null ? (
                    <span className="text-muted-foreground text-[11px] italic">NULL</span>
                  ) : isByteaCell(value) ? (
                    <pre className="bg-secondary/60 max-h-40 overflow-auto rounded p-2 font-mono text-[11px] whitespace-pre-wrap">
                      {text}
                    </pre>
                  ) : category === "json" || Array.isArray(value) ? (
                    <pre className="bg-secondary/60 max-h-60 overflow-auto rounded p-2 font-mono text-[11px] whitespace-pre-wrap break-all">
                      {text}
                    </pre>
                  ) : typeof value === "boolean" ? (
                    <span className="font-mono text-[12px]">{value ? "true" : "false"}</span>
                  ) : (
                    <pre className="font-mono text-[11px] break-all whitespace-pre-wrap">
                      {text}
                    </pre>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>

      <p className="text-muted-foreground border-t px-3 py-2 text-[10px]">
        Read-only view. Values are shown as returned by PostgreSQL; dates and timestamps use
        PostgreSQL&apos;s text format.
      </p>
    </aside>
  );
}
