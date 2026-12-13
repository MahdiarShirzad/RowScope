"use client";

import type { DataCellValue, RelationColumn } from "@rowscope/shared-types";
import { columnCategory } from "@rowscope/shared-types";
import { cn } from "@rowscope/ui/lib/utils";
import { Binary, Braces, Maximize2 } from "lucide-react";

export function isByteaCell(
  value: DataCellValue,
): value is { $type: "bytea"; byteLength: number; previewBase64: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    value.$type === "bytea" &&
    typeof value.byteLength === "number"
  );
}

export function parseJsonCell(value: DataCellValue): unknown {
  if (typeof value !== "string") {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** Compact, type-aware summary used inside a grid cell. */
export function cellText(column: RelationColumn, value: DataCellValue): string {
  if (value === null) {
    return "NULL";
  }

  if (isByteaCell(value)) {
    return `${value.byteLength} bytes`;
  }

  if (Array.isArray(value)) {
    return value
      .map((entry) =>
        entry === null ? "NULL" : typeof entry === "string" ? entry : JSON.stringify(entry),
      )
      .join(", ");
  }

  if (columnCategory(column) === "json") {
    return typeof value === "string" ? value : JSON.stringify(value);
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  return String(value);
}

/** Full readable value used by the inspector. */
export function fullCellText(value: DataCellValue): string {
  if (value === null) {
    return "NULL";
  }

  if (isByteaCell(value)) {
    return `Binary data, ${value.byteLength} bytes\nPreview (base64): ${value.previewBase64 || "(empty)"}`;
  }

  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "object") {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }

  return String(value);
}

export function CellValue({
  column,
  value,
  onInspect,
}: {
  column: RelationColumn;
  value: DataCellValue;
  onInspect: () => void;
}) {
  const category = columnCategory(column);

  if (value === null) {
    return (
      <span
        className="text-muted-foreground bg-secondary/80 rounded px-1 text-[10px] font-medium tracking-wide italic"
        title="SQL NULL"
      >
        NULL
      </span>
    );
  }

  if (isByteaCell(value)) {
    return (
      <button
        type="button"
        onClick={onInspect}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-[11px]"
        title="Inspect binary value"
      >
        <Binary className="size-3" aria-hidden="true" />
        {value.byteLength} B
      </button>
    );
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return (
        <span className="text-muted-foreground font-mono text-[11px]" title="Empty array">
          []
        </span>
      );
    }

    return (
      <button
        type="button"
        onClick={onInspect}
        className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-[11px]"
        title={cellText(column, value)}
      >
        <span className="border-border bg-card rounded border px-1 font-mono">
          {value.length} {value.length === 1 ? "item" : "items"}
        </span>
        <Maximize2 className="size-2.5" aria-hidden="true" />
      </button>
    );
  }

  if (category === "json") {
    const parsed = parseJsonCell(value);
    const summary =
      typeof parsed === "object" && parsed !== null
        ? Array.isArray(parsed)
          ? `[${parsed.length}]`
          : `{${Object.keys(parsed as Record<string, unknown>).length}}`
        : String(parsed);

    return (
      <button
        type="button"
        onClick={onInspect}
        className="text-muted-foreground hover:text-foreground inline-flex max-w-full items-center gap-1"
        title={cellText(column, value)}
      >
        <Braces className="size-3 shrink-0" aria-hidden="true" />
        <span className="truncate font-mono text-[11px]">{summary}</span>
      </button>
    );
  }

  if (typeof value === "boolean") {
    return <span className="font-mono text-[12px]">{value ? "true" : "false"}</span>;
  }

  if (typeof value === "object") {
    return (
      <button
        type="button"
        onClick={onInspect}
        className="text-muted-foreground hover:text-foreground block max-w-[340px] truncate text-left font-mono text-[11px]"
        title="Inspect structured value"
      >
        {JSON.stringify(value)}
      </button>
    );
  }

  if (typeof value === "number" || category === "bigint" || category === "numeric") {
    return (
      <span
        className={cn(
          "block truncate text-right font-mono text-[12px] tabular-nums",
          category === "bigint" || category === "numeric" ? "text-foreground" : "",
        )}
        title={String(value)}
      >
        {String(value)}
      </span>
    );
  }

  const text = String(value);

  if (text.length === 0) {
    return (
      <span className="text-muted-foreground font-mono text-[11px]" title="Empty string">
        &quot;&quot;
      </span>
    );
  }

  const needsInspection = text.length > 80 || text.includes("\n");

  return (
    <span className="flex min-w-0 items-center gap-1">
      <span
        className={cn(
          "block max-w-[340px] truncate",
          category === "date" ||
            category === "time" ||
            category === "timestamp" ||
            category === "timestamptz" ||
            category === "uuid" ||
            category === "network" ||
            category === "enum"
            ? "font-mono text-[12px]"
            : "text-[13px]",
        )}
        title={needsInspection ? undefined : text}
      >
        {text}
      </span>
      {needsInspection ? (
        <button
          type="button"
          onClick={onInspect}
          aria-label={`Inspect ${column.name}`}
          title="Inspect full value"
          className="text-muted-foreground hover:text-foreground shrink-0"
        >
          <Maximize2 className="size-3" aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}
