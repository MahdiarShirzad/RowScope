"use client";

import type { SqlHistoryEntry } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { Input } from "@rowscope/ui/components/input";
import { cn } from "@rowscope/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Loader2, RotateCcw, Search, Trash2, TriangleAlert, X } from "lucide-react";
import { useState } from "react";

import { useDebouncedValue } from "@/lib/data";
import { clearQueryHistory, fetchQueryHistory } from "@/lib/sql-api";
import { formatDuration, formatHistoryTime, sqlHistoryKeys } from "@/lib/sql";

function statusClass(status: SqlHistoryEntry["status"]): string {
  if (status === "error") {
    return "bg-destructive";
  }

  if (status === "cancelled") {
    return "bg-muted-foreground";
  }

  return "bg-emerald-600";
}

export function SqlHistory({
  connectionId,
  database,
  onLoadSql,
  onClose,
}: {
  connectionId: string;
  database: string;
  onLoadSql: (sql: string) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const historyQuery = useQuery({
    queryKey: sqlHistoryKeys.list(connectionId, database, debouncedSearch),
    queryFn: ({ signal }) =>
      fetchQueryHistory(
        connectionId,
        {
          database,
          search: debouncedSearch || undefined,
          limit: 100,
        },
        signal,
      ),
  });
  const clearMutation = useMutation({
    mutationFn: () => clearQueryHistory(connectionId, database),
    onSuccess: async () => {
      setConfirmClear(false);
      await queryClient.invalidateQueries({ queryKey: sqlHistoryKeys.all(connectionId) });
    },
  });
  const entries = historyQuery.data ?? [];

  return (
    <aside
      aria-label="Query history"
      className="bg-card absolute inset-y-0 right-0 z-30 flex w-80 max-w-full flex-col border-l shadow-xl xl:static xl:shadow-none"
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Clock className="text-muted-foreground size-3.5" aria-hidden="true" />
          <h2 className="text-xs font-semibold tracking-tight">History</h2>
          <Badge variant="secondary" className="text-[10px]">
            {database}
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6"
          aria-label="Close query history"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>

      <div className="flex shrink-0 flex-col gap-1.5 border-b p-2">
        <div className="relative">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            aria-label="Search query history"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search SQL…"
            className="h-7 pr-2 pl-7 text-xs"
          />
        </div>

        {confirmClear ? (
          <div className="border-destructive/30 bg-destructive/5 rounded-md border p-2">
            <p className="text-destructive text-[11px] leading-relaxed">
              Clear all saved history for {database}? This cannot be undone.
            </p>
            <div className="mt-1.5 flex gap-1">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-6"
                disabled={clearMutation.isPending}
                onClick={() => clearMutation.mutate()}
              >
                Clear history
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6"
                onClick={() => setConfirmClear(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 justify-start text-[11px]"
            disabled={entries.length === 0}
            onClick={() => setConfirmClear(true)}
          >
            <Trash2 aria-hidden="true" />
            Clear history
          </Button>
        )}

        {clearMutation.error ? (
          <p role="alert" className="text-destructive text-[11px]">
            {clearMutation.error.message}
          </p>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {historyQuery.isPending ? (
          <p role="status" className="text-muted-foreground flex items-center gap-2 p-3 text-xs">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            Loading history…
          </p>
        ) : historyQuery.error ? (
          <div role="alert" className="flex flex-col items-start gap-2 p-3 text-xs">
            <span className="text-destructive flex items-start gap-1.5">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {historyQuery.error.message}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void historyQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : entries.length === 0 ? (
          <p className="text-muted-foreground p-3 text-xs leading-relaxed">
            {debouncedSearch
              ? "No history matches this search."
              : "Executed statements appear here. History is saved on this computer and linked to this connection."}
          </p>
        ) : (
          <ul className="flex flex-col gap-1" aria-label="Saved SQL executions">
            {entries.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => onLoadSql(entry.sql)}
                  title={entry.sql}
                  className="hover:bg-secondary/70 focus-visible:ring-ring w-full rounded-md px-2 py-1.5 text-left focus-visible:ring-2 focus-visible:outline-none"
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn("size-1.5 shrink-0 rounded-full", statusClass(entry.status))}
                      aria-hidden="true"
                    />
                    <span className="text-muted-foreground text-[10px]">
                      {formatHistoryTime(entry.createdAt)}
                    </span>
                    <span className="text-muted-foreground ml-auto text-[10px]">
                      {formatDuration(entry.durationMs)}
                      {entry.status === "success"
                        ? ` · ${entry.rowCount} ${entry.rowCount === 1 ? "row" : "rows"}`
                        : ""}
                    </span>
                  </span>
                  <span className="mt-1 line-clamp-2 block font-mono text-[11px] leading-snug break-all">
                    {entry.sql}
                  </span>
                  {entry.errorMessage ? (
                    <span className="text-destructive mt-1 line-clamp-2 block text-[10px] leading-snug">
                      {entry.errorMessage}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="text-muted-foreground flex shrink-0 items-center gap-1 border-t px-3 py-2 text-[10px] leading-relaxed">
        <RotateCcw className="size-3" aria-hidden="true" />
        Select an entry to load its SQL into the active tab.
      </div>
    </aside>
  );
}
