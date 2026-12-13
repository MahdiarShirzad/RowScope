"use client";

import type {
  DataCellValue,
  DataDeleteResponse,
  DataMutationScalar,
  DataRow,
} from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { Loader2, Trash2, TriangleAlert, X } from "lucide-react";
import { useState } from "react";

import { deleteRecord } from "@/lib/mutation-api";

import { fullCellText } from "./cell-value";

function scalarValue(value: DataCellValue): DataMutationScalar | null {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  return null;
}

export function DeleteRecordDialog({
  connectionId,
  database,
  schema,
  relation,
  row,
  rowNumber,
  primaryKeyColumns,
  onClose,
  onDeleted,
}: {
  connectionId: string;
  database: string;
  schema: string;
  relation: string;
  row: DataRow;
  rowNumber: number;
  primaryKeyColumns: string[];
  onClose: () => void;
  onDeleted: (result: DataDeleteResponse) => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    if (deleting) {
      return;
    }

    if (!row.version) {
      setError("This row has no version token. Refresh the records and try again.");

      return;
    }

    const primaryKey: Record<string, DataMutationScalar> = {};

    for (const name of primaryKeyColumns) {
      const value = scalarValue(row.values[name] ?? null);

      if (value === null) {
        setError("A primary key value is missing, so the record cannot be identified.");

        return;
      }

      primaryKey[name] = value;
    }

    setDeleting(true);
    setError(null);

    try {
      const result = await deleteRecord(connectionId, database, schema, relation, {
        primaryKey,
        expectedVersion: row.version,
      });

      onDeleted(result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The record could not be deleted.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/20 p-4">
      <div
        role="dialog"
        aria-label="Delete record"
        className="bg-card w-full max-w-sm rounded-lg border shadow-xl"
      >
        <div className="flex items-center justify-between border-b px-3 py-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Trash2 className="text-destructive size-3.5" aria-hidden="true" />
            Delete record
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Close delete confirmation"
            onClick={onClose}
            disabled={deleting}
          >
            <X aria-hidden="true" />
          </Button>
        </div>

        <div className="flex flex-col gap-2 px-3 py-3 text-xs">
          <p>
            Delete row {rowNumber} from{" "}
            <span className="font-mono">
              {schema}.{relation}
            </span>
            ?
          </p>
          <p className="text-muted-foreground text-[11px]">
            This deletes the record from the PostgreSQL database immediately. It cannot be undone
            from RowScope.
          </p>

          <dl className="bg-secondary/50 divide-border mt-1 divide-y rounded border text-[11px]">
            {primaryKeyColumns.map((name) => (
              <div key={name} className="flex items-start justify-between gap-2 px-2 py-1">
                <dt className="font-mono">{name}</dt>
                <dd className="max-w-52 truncate font-mono">
                  {fullCellText(row.values[name] ?? null)}
                </dd>
              </div>
            ))}
          </dl>

          {error ? (
            <p
              role="alert"
              className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-1.5 rounded border px-2 py-1.5 text-[11px]"
            >
              <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t px-3 py-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={deleting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => void remove()}
            disabled={deleting}
          >
            {deleting ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 aria-hidden="true" />
            )}
            {deleting ? "Deleting…" : "Delete record"}
          </Button>
        </div>
      </div>
    </div>
  );
}
