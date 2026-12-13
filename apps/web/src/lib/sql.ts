import type { DataCellValue, SqlResultSet } from "@rowscope/shared-types";

export interface SqlUiError {
  message: string;
  code?: string;
  position?: number;
}

export const sqlHistoryKeys = {
  all: (connectionId: string) => ["query-history", connectionId] as const,
  list: (connectionId: string, database: string, search: string) =>
    [...sqlHistoryKeys.all(connectionId), database, search] as const,
};

export function isBinaryCell(value: DataCellValue): value is {
  $type: "bytea";
  byteLength: number;
  previewBase64: string;
} {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value) && value.$type === "bytea"
  );
}

function isJsonType(dataType: string | null): boolean {
  return dataType === "json" || dataType === "jsonb";
}

/** One-line text for a result cell. Objects stay structured, not "[object Object]". */
export function sqlCellText(value: DataCellValue, dataType: string | null): string {
  if (value === null) {
    return "NULL";
  }

  if (isBinaryCell(value)) {
    return `\\x[${value.byteLength} bytes]`;
  }

  if (Array.isArray(value)) {
    return value
      .map((entry) =>
        entry === null ? "NULL" : typeof entry === "string" ? entry : JSON.stringify(entry),
      )
      .join(", ");
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  if (isJsonType(dataType) && typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value));
    } catch {
      return value;
    }
  }

  return String(value);
}

/** Full value for the inspector. JSON and arrays are pretty-printed. */
export function fullSqlCellText(value: DataCellValue, dataType: string | null): string {
  if (value === null) {
    return "NULL";
  }

  if (isBinaryCell(value)) {
    return `Binary data, ${value.byteLength} bytes\nPreview (base64): ${
      value.previewBase64 || "(empty)"
    }`;
  }

  if (typeof value === "string") {
    if (isJsonType(dataType)) {
      try {
        return JSON.stringify(JSON.parse(value), null, 2);
      } catch {
        return value;
      }
    }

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

function csvField(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

/** CSV uses PostgreSQL's returned text and keeps exact bigint/numeric digits. */
export function resultSetToCsv(set: SqlResultSet): string {
  const lines: string[] = [];
  lines.push(set.columns.map((column) => csvField(column.name)).join(","));

  for (const row of set.rows) {
    lines.push(
      row
        .map((value, index) =>
          csvField(value === null ? "" : sqlCellText(value, set.columns[index]?.dataType ?? null)),
        )
        .join(","),
    );
  }

  return `${lines.join("\r\n")}\r\n`;
}

export function downloadCsv(filename: string, content: string): void {
  if (typeof window === "undefined") {
    return;
  }

  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function csvFilename(database: string, index: number): string {
  const safeDatabase = database.replaceAll(/[^a-zA-Z0-9._-]+/g, "_") || "query";
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  return `${safeDatabase}-result-${index + 1}-${stamp}.csv`;
}

export function formatDuration(milliseconds: number): string {
  if (milliseconds < 1000) {
    return `${Math.round(milliseconds)} ms`;
  }

  return `${(milliseconds / 1000).toFixed(1)} s`;
}

export function formatHistoryTime(createdAt: string): string {
  const date = new Date(createdAt);

  if (Number.isNaN(date.getTime())) {
    return createdAt;
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function lineAndColumn(sql: string, position: number): { line: number; column: number } {
  const before = sql.slice(0, Math.max(0, position - 1));
  const lines = before.split("\n");

  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  document.execCommand("copy");
  area.remove();
}
