"use client";

import type { SqlExecutionResponse } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { Input } from "@rowscope/ui/components/input";
import { cn } from "@rowscope/ui/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { Clock, Loader2, Play, Plus, Square, SquareTerminal, TriangleAlert, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { Modal } from "@/components/connections/modal";
import { ApiRequestError } from "@/lib/api";
import { cancelSql, executeSql } from "@/lib/sql-api";
import { sqlHistoryKeys, type SqlUiError } from "@/lib/sql";

import { SqlHistory } from "./sql-history";
import { SqlResults } from "./sql-results";

const SqlEditor = dynamic(() => import("./sql-editor").then((module) => module.SqlEditor), {
  ssr: false,
  loading: () => (
    <p role="status" className="text-muted-foreground flex items-center gap-2 p-4 text-xs">
      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      Loading SQL editor…
    </p>
  ),
});

interface SqlTab {
  id: string;
  title: string;
  sql: string;
  selection: string;
  executedSql: string | null;
  dirty: boolean;
  running: boolean;
  cancelling: boolean;
  executionId: string | null;
  result: SqlExecutionResponse | null;
  error: SqlUiError | null;
}

let tabCounter = 0;

function uuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replaceAll(/[xy]/g, (character) => {
    const random = (Math.random() * 16) | 0;
    const value = character === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function createTab(sql = ""): SqlTab {
  tabCounter += 1;

  return {
    id: uuid(),
    title: `Query ${tabCounter}`,
    sql,
    selection: "",
    executedSql: null,
    dirty: sql.length > 0,
    running: false,
    cancelling: false,
    executionId: null,
    result: null,
    error: null,
  };
}

function toUiError(error: unknown): SqlUiError {
  if (error instanceof ApiRequestError) {
    return { message: error.message, code: error.code, position: error.position };
  }

  return {
    message: error instanceof Error ? error.message : "The statement could not be executed.",
  };
}

export function SqlWorkspace({
  connectionId,
  connectionName,
  database,
  initialSql,
  initialNotice,
  onClose,
}: {
  connectionId: string;
  connectionName: string;
  database: string;
  initialSql?: string;
  initialNotice?: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [tabs, setTabs] = useState<SqlTab[]>(() => [createTab(initialSql)]);
  const [activeId, setActiveId] = useState(() => tabs[0]?.id ?? "");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closeWorkspace, setCloseWorkspace] = useState(false);
  const [notice, setNotice] = useState<string | null>(initialNotice ?? null);
  const renameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!notice) {
      return;
    }

    const timer = window.setTimeout(() => setNotice(null), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (renamingId) {
      renameInput.current?.focus();
      renameInput.current?.select();
    }
  }, [renamingId]);

  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  const closingTab = tabs.find((tab) => tab.id === closingId) ?? null;
  const unsavedCount = tabs.filter((tab) => tab.dirty).length;
  const runningCount = tabs.filter((tab) => tab.running).length;

  const updateTab = (id: string, patch: Partial<SqlTab>) => {
    setTabs((current) => current.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)));
  };

  const editorChanged = (sql: string, selection: string) => {
    if (!active) {
      return;
    }

    updateTab(active.id, {
      sql,
      selection,
      dirty: sql !== active.sql ? true : active.dirty,
    });
  };

  const run = async () => {
    if (!active || active.running) {
      return;
    }

    const statement = (active.selection.trim() || active.sql).trim();

    if (statement.length === 0) {
      updateTab(active.id, { error: { message: "Enter a SQL statement to run." }, result: null });
      return;
    }

    const executionId = uuid();
    updateTab(active.id, {
      running: true,
      cancelling: false,
      executionId,
      executedSql: statement,
      result: null,
      error: null,
    });

    try {
      const response = await executeSql(connectionId, database, { executionId, sql: statement });
      updateTab(active.id, { result: response, running: false, executionId: null });
    } catch (error) {
      updateTab(active.id, {
        error: toUiError(error),
        running: false,
        executionId: null,
      });
    } finally {
      await queryClient.invalidateQueries({ queryKey: sqlHistoryKeys.all(connectionId) });
    }
  };

  const cancel = async () => {
    if (!active || !active.running || !active.executionId) {
      return;
    }

    updateTab(active.id, { cancelling: true });

    try {
      const response = await cancelSql(connectionId, database, active.executionId);

      if (!response.cancelled) {
        setNotice("The statement finished before the cancel request arrived.");
      }
    } catch (error) {
      updateTab(active.id, { cancelling: false, error: toUiError(error) });
    }
  };

  const clearResults = () => {
    if (active) {
      updateTab(active.id, { result: null, error: null, executedSql: null });
    }
  };

  const addTab = () => {
    const tab = createTab();
    setTabs((current) => [...current, tab]);
    setActiveId(tab.id);
  };

  const removeTab = (id: string) => {
    const index = tabs.findIndex((tab) => tab.id === id);
    const target = tabs[index];

    if (target?.running && target.executionId) {
      void cancelSql(connectionId, database, target.executionId).catch(() => undefined);
    }

    const remaining = tabs.filter((tab) => tab.id !== id);

    if (remaining.length === 0) {
      const replacement = createTab();
      setTabs([replacement]);
      setActiveId(replacement.id);
    } else {
      setTabs(remaining);

      if (activeId === id) {
        setActiveId(remaining[Math.max(0, index - 1)]?.id ?? remaining[0]?.id ?? "");
      }
    }

    setClosingId(null);
  };

  const requestClose = (tab: SqlTab) => {
    if (tab.dirty || tab.running) {
      setClosingId(tab.id);
    } else {
      removeTab(tab.id);
    }
  };

  const startRename = (tab: SqlTab) => {
    setRenamingId(tab.id);
    setRenameValue(tab.title);
  };

  const finishRename = () => {
    if (!renamingId) {
      return;
    }

    const next = renameValue.trim();

    if (next.length > 0) {
      updateTab(renamingId, { title: next.slice(0, 40) });
    }

    setRenamingId(null);
  };

  const loadHistorySql = (sql: string) => {
    if (!active) {
      return;
    }

    updateTab(active.id, {
      sql,
      selection: "",
      executedSql: null,
      result: null,
      error: null,
      dirty: true,
    });
    setNotice("History SQL loaded into the active tab.");
  };

  const requestWorkspaceClose = () => {
    if (unsavedCount > 0 || runningCount > 0) {
      setCloseWorkspace(true);
      return;
    }

    onClose();
  };

  if (!active) {
    return null;
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="bg-card flex h-10 shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <SquareTerminal className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate text-xs font-semibold tracking-tight">SQL Workspace</span>
          <span className="text-muted-foreground hidden truncate text-[11px] sm:inline">
            {connectionName}
          </span>
          <Badge variant="outline" className="max-w-40 truncate font-mono text-[10px]">
            {database}
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7"
          aria-label="Close SQL workspace"
          onClick={requestWorkspaceClose}
        >
          <X aria-hidden="true" />
          <span className="hidden sm:inline">Explorer</span>
        </Button>
      </div>

      <div className="bg-card flex shrink-0 items-end gap-1 overflow-x-auto border-b px-2 pt-1">
        <div role="tablist" aria-label="SQL query tabs" className="flex min-w-0 items-end gap-0.5">
          {tabs.map((tab) => {
            const isActive = tab.id === active.id;

            return (
              <div
                key={tab.id}
                className={cn(
                  "group flex max-w-56 items-center gap-1 rounded-t-md border border-b-0 px-1.5",
                  isActive
                    ? "bg-background text-foreground border-border"
                    : "text-muted-foreground hover:bg-secondary/60 border-transparent",
                )}
              >
                {renamingId === tab.id ? (
                  <Input
                    ref={renameInput}
                    aria-label={`Rename ${tab.title}`}
                    value={renameValue}
                    maxLength={40}
                    onChange={(event) => setRenameValue(event.target.value)}
                    onBlur={finishRename}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        finishRename();
                      } else if (event.key === "Escape") {
                        setRenamingId(null);
                      }
                    }}
                    className="h-6 w-32 px-1 py-0 text-xs"
                  />
                ) : (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    title="Double-click to rename"
                    onClick={() => setActiveId(tab.id)}
                    onDoubleClick={() => startRename(tab)}
                    className="focus-visible:ring-ring min-w-0 truncate rounded-sm py-1 text-xs focus-visible:ring-2 focus-visible:outline-none"
                  >
                    {tab.title}
                    {tab.dirty ? (
                      <span className="ml-0.5" aria-label="Unsaved changes">
                        *
                      </span>
                    ) : null}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Close ${tab.title}`}
                  title="Close tab"
                  onClick={() => requestClose(tab)}
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm p-0.5 opacity-60 group-hover:opacity-100 focus-visible:ring-2 focus-visible:outline-none"
                >
                  {tab.running ? (
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <X className="size-3" aria-hidden="true" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="mb-0.5 size-6 shrink-0"
          aria-label="New query tab"
          title="New query tab"
          onClick={addTab}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>

      <div className="bg-card flex h-9 shrink-0 flex-wrap items-center gap-1.5 border-b px-2">
        <Button
          type="button"
          size="sm"
          className="h-7"
          aria-label="Run SQL"
          onClick={() => void run()}
          disabled={active.running}
        >
          {active.running ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <Play aria-hidden="true" />
          )}
          {active.selection.trim() ? "Run selection" : "Run"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7"
          aria-label="Cancel SQL"
          onClick={() => void cancel()}
          disabled={!active.running || active.cancelling}
        >
          {active.cancelling ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <Square aria-hidden="true" />
          )}
          {active.cancelling ? "Cancelling…" : "Cancel"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7"
          onClick={clearResults}
          disabled={!active.result && !active.error}
        >
          Clear results
        </Button>
        <span className="text-muted-foreground hidden text-[10px] md:inline">
          Ctrl+Enter runs {active.selection.trim() ? "the selection" : "all SQL"}
        </span>

        {notice ? (
          <span role="status" className="text-muted-foreground truncate text-[11px]">
            {notice}
          </span>
        ) : null}

        <Button
          type="button"
          variant={historyOpen ? "secondary" : "ghost"}
          size="sm"
          className="ml-auto h-7"
          aria-expanded={historyOpen}
          onClick={() => setHistoryOpen((open) => !open)}
        >
          <Clock aria-hidden="true" />
          History
        </Button>
      </div>

      {active.running ? (
        <p
          role="status"
          className="text-muted-foreground flex items-center gap-2 border-b px-3 py-1 text-[11px]"
        >
          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
          Running as the connected PostgreSQL user. You can cancel this statement.
        </p>
      ) : null}

      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <section
            aria-label="SQL editor pane"
            className="bg-card flex min-h-44 shrink-0 basis-[38%] flex-col overflow-hidden border-b"
          >
            <SqlEditor
              key={active.id}
              value={active.sql}
              onChange={editorChanged}
              onRun={() => void run()}
            />
          </section>
          <section
            aria-label="SQL results"
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <SqlResults
              key={`${active.id}-${active.result?.executionId ?? "empty"}-${active.error?.message ?? ""}`}
              response={active.result}
              error={active.error}
              sql={active.executedSql ?? active.sql}
              database={database}
              onClear={clearResults}
              onNotice={setNotice}
            />
          </section>
        </div>

        {historyOpen ? (
          <SqlHistory
            connectionId={connectionId}
            database={database}
            onLoadSql={loadHistorySql}
            onClose={() => setHistoryOpen(false)}
          />
        ) : null}
      </div>

      {closingTab ? (
        <Modal
          open
          onClose={() => setClosingId(null)}
          title={`Close ${closingTab.title}?`}
          className="max-w-md"
        >
          <p className="text-muted-foreground text-xs leading-relaxed">
            {closingTab.running
              ? "This tab has a running statement. Closing the tab sends a cancel request."
              : "This tab has SQL that is not saved. Closing it discards the SQL and its results."}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setClosingId(null)}>
              Keep tab
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => removeTab(closingTab.id)}
            >
              Close tab
            </Button>
          </div>
        </Modal>
      ) : null}

      {closeWorkspace ? (
        <Modal
          open
          onClose={() => setCloseWorkspace(false)}
          title="Close SQL Workspace?"
          className="max-w-md"
        >
          <p className="text-muted-foreground flex items-start gap-2 text-xs leading-relaxed">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {unsavedCount > 0
              ? `${unsavedCount} ${unsavedCount === 1 ? "tab has" : "tabs have"} unsaved SQL. `
              : ""}
            {runningCount > 0
              ? `${runningCount} ${runningCount === 1 ? "statement is" : "statements are"} still running and will be cancelled. `
              : ""}
            The editor content and results will be lost.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setCloseWorkspace(false)}
            >
              Keep working
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => {
                setCloseWorkspace(false);
                onClose();
              }}
            >
              Close workspace
            </Button>
          </div>
        </Modal>
      ) : null}
    </main>
  );
}
