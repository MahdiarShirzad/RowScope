"use client";

import type { SavedVisualQuery } from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/connections/modal";
import {
  deleteSavedVisualQuery,
  duplicateSavedVisualQuery,
  fetchSavedVisualQueries,
} from "@/lib/builder-api";
import { savedQueryKeys } from "@/lib/builder";
import { formatHistoryTime } from "@/lib/sql";

export function BuilderSavedDialog({
  open,
  connectionId,
  database,
  onClose,
  onOpen,
  onDeleted,
  onNotice,
}: {
  open: boolean;
  connectionId: string;
  database: string;
  onClose: () => void;
  onOpen: (query: SavedVisualQuery) => void;
  onDeleted: (queryId: string) => void;
  onNotice: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const savedQuery = useQuery({
    queryKey: savedQueryKeys.list(connectionId, database),
    queryFn: ({ signal }) => fetchSavedVisualQueries(connectionId, database, signal),
    enabled: open,
  });
  const duplicateMutation = useMutation({
    mutationFn: (queryId: string) => duplicateSavedVisualQuery(connectionId, queryId),
    onSuccess: async (copy) => {
      setError(null);
      onNotice(`Duplicated as "${copy.name}".`);
      await queryClient.invalidateQueries({ queryKey: savedQueryKeys.all(connectionId) });
    },
    onError: (caught) => {
      setError(caught instanceof Error ? caught.message : "The query could not be duplicated.");
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (queryId: string) => deleteSavedVisualQuery(connectionId, queryId),
    onSuccess: async (_result, queryId) => {
      setDeletingId(null);
      setError(null);
      onDeleted(queryId);
      onNotice("Saved query deleted.");
      await queryClient.invalidateQueries({ queryKey: savedQueryKeys.all(connectionId) });
    },
    onError: (caught) => {
      setError(caught instanceof Error ? caught.message : "The query could not be deleted.");
    },
  });
  const entries = savedQuery.data ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Saved queries"
      description={`Queries saved for ${database}. They keep canvas positions, tables, joins, filters, and values.`}
      className="max-w-2xl"
    >
      {savedQuery.isPending ? (
        <p role="status" className="text-muted-foreground flex items-center gap-2 text-xs">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          Loading saved queries…
        </p>
      ) : savedQuery.error ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-xs">
          <span className="text-destructive flex items-start gap-1.5">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {savedQuery.error.message}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void savedQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : entries.length === 0 ? (
        <p className="text-muted-foreground text-xs leading-relaxed">
          No saved queries for this database. Build a query, then choose Save.
        </p>
      ) : (
        <ul className="flex max-h-[55vh] flex-col gap-1 overflow-y-auto" aria-label="Saved queries">
          {entries.map((entry) => (
            <li key={entry.id} className="border-border rounded-md border p-2">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{entry.name}</p>
                  <p className="text-muted-foreground text-[10px]">
                    {entry.definition.sources.length} tables · {entry.definition.select.length}{" "}
                    columns · updated {formatHistoryTime(entry.updatedAt)}
                  </p>
                </div>
                {deletingId === entry.id ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      className="h-6 text-[10px]"
                      aria-label={`Confirm delete ${entry.name}`}
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(entry.id)}
                    >
                      Delete
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[10px]"
                      onClick={() => setDeletingId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      className="h-6 text-[10px]"
                      aria-label={`Open ${entry.name}`}
                      onClick={() => onOpen(entry)}
                    >
                      Open
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 text-[10px]"
                      aria-label={`Duplicate ${entry.name}`}
                      disabled={duplicateMutation.isPending}
                      onClick={() => duplicateMutation.mutate(entry.id)}
                    >
                      Duplicate
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive size-6"
                      aria-label={`Delete ${entry.name}`}
                      onClick={() => setDeletingId(entry.id)}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {error ? (
        <p role="alert" className="text-destructive mt-2 text-[11px]">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex justify-end">
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  );
}
