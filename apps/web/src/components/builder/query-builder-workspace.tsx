"use client";

import type {
  RelationStructure,
  SavedVisualQuery,
  VisualQueryDefinition,
  VisualQueryExecuteResponse,
} from "@rowscope/shared-types";
import { generateVisualSql } from "@rowscope/query-builder";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { Input } from "@rowscope/ui/components/input";
import { cn } from "@rowscope/ui/lib/utils";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  FilePlus2,
  FolderOpen,
  Loader2,
  PanelLeft,
  PanelRight,
  Play,
  Save,
  Square,
  TriangleAlert,
  Workflow,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Modal } from "@/components/connections/modal";
import { ApiRequestError } from "@/lib/api";
import {
  addSource,
  autoLayout,
  cloneDefinition,
  createDefinition,
  definitionHasContent,
  definitionSignature,
  moveSource,
  newId,
  nextSourcePosition,
  paginationLabel,
  removeSource,
  savedSignature,
  savedQueryKeys,
  toggleColumn,
  UNTITLED_QUERY_NAME,
} from "@/lib/builder";
import {
  createSavedVisualQuery,
  executeVisualQuery,
  updateSavedVisualQuery,
} from "@/lib/builder-api";
import { fetchRelationStructure } from "@/lib/explorer-api";
import { explorerKeys } from "@/lib/explorer";
import { cancelSql } from "@/lib/sql-api";
import { sqlHistoryKeys, type SqlUiError } from "@/lib/sql";

import { BuilderCanvas } from "./builder-canvas";
import { BuilderConfigPanel, type BuilderConfigTab } from "./builder-config-panel";
import { BuilderSavedDialog } from "./builder-saved-dialog";
import { BuilderSqlPanel, type BuilderSqlTab } from "./builder-sql-panel";
import { BuilderTablePicker, relationKey } from "./builder-table-picker";

type ConfirmState = { kind: "new" } | { kind: "close" } | { kind: "open"; query: SavedVisualQuery };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toUiError(error: unknown): SqlUiError {
  if (error instanceof ApiRequestError) {
    return { message: error.message, code: error.code, position: error.position };
  }

  return {
    message: error instanceof Error ? error.message : "The visual query could not be run.",
  };
}

export function QueryBuilderWorkspace({
  connectionId,
  connectionName,
  database,
  initialSchema,
  onClose,
  onOpenSql,
}: {
  connectionId: string;
  connectionName: string;
  database: string;
  initialSchema: string | null;
  onClose: () => void;
  onOpenSql: (sql: string, parameterCount: number) => void;
}) {
  const queryClient = useQueryClient();
  const [definition, setDefinition] = useState<VisualQueryDefinition>(createDefinition);
  const [name, setName] = useState(UNTITLED_QUERY_NAME);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [configTab, setConfigTab] = useState<BuilderConfigTab>("select");
  const [sqlTab, setSqlTab] = useState<BuilderSqlTab>("sql");
  const [mobilePanel, setMobilePanel] = useState<"tables" | "config" | null>(null);
  const [savedOpen, setSavedOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [bottomHeight, setBottomHeight] = useState(320);
  const [configWidth, setConfigWidth] = useState(340);
  const [running, setRunning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [executionId, setExecutionId] = useState<string | null>(null);
  const [response, setResponse] = useState<VisualQueryExecuteResponse | null>(null);
  const [executionError, setExecutionError] = useState<SqlUiError | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const structureQueries = useQueries({
    queries: definition.sources.map((source) => ({
      queryKey: explorerKeys.structure(connectionId, database, source.schema, source.relation),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchRelationStructure(connectionId, database, source.schema, source.relation, signal),
      staleTime: 30_000,
    })),
  });
  const structures: Record<string, RelationStructure | undefined> = {};

  definition.sources.forEach((source, index) => {
    structures[source.id] = structureQueries[index]?.data;
  });

  const generated = useMemo(() => {
    try {
      const result = generateVisualSql(definition);

      return { sql: result.sql, parameters: result.parameters, error: null };
    } catch (error) {
      return {
        sql: "",
        parameters: [] as [],
        error: error instanceof Error ? error.message : "The query is incomplete.",
      };
    }
  }, [definition]);

  const dirty = savedId
    ? savedSnapshot !== definitionSignature(name.trim(), definition)
    : definitionHasContent(definition) || name.trim() !== UNTITLED_QUERY_NAME;

  useEffect(() => {
    if (!notice) {
      return;
    }

    if (noticeTimer.current !== null) {
      window.clearTimeout(noticeTimer.current);
    }

    noticeTimer.current = window.setTimeout(() => setNotice(null), 3000);

    return () => {
      if (noticeTimer.current !== null) {
        window.clearTimeout(noticeTimer.current);
      }
    };
  }, [notice]);

  const update = (change: (current: VisualQueryDefinition) => VisualQueryDefinition) => {
    setDefinition(change);
    setExecutionError(null);
  };

  const resetQuery = () => {
    setDefinition(createDefinition());
    setName(UNTITLED_QUERY_NAME);
    setSavedId(null);
    setSavedSnapshot(null);
    setSelectedSourceId(null);
    setConfigTab("select");
    setSqlTab("sql");
    setResponse(null);
    setExecutionError(null);
    setSaveError(null);
    setNotice("Started a new visual query.");
  };

  const applySaved = (query: SavedVisualQuery) => {
    setDefinition(cloneDefinition(query.definition));
    setName(query.name);
    setSavedId(query.id);
    setSavedSnapshot(savedSignature(query));
    setSelectedSourceId(query.definition.sources[0]?.id ?? null);
    setConfigTab("select");
    setSqlTab("sql");
    setResponse(null);
    setExecutionError(null);
    setSaveError(null);
    setSavedOpen(false);
    setNotice(`Opened "${query.name}".`);
  };

  const requestClose = () => {
    if (running) {
      setNotice("Cancel the running query before you close the builder.");

      return;
    }

    if (dirty) {
      setConfirm({ kind: "close" });

      return;
    }

    onClose();
  };

  const requestNew = () => {
    if (running) {
      setNotice("Cancel the running query before you start a new query.");

      return;
    }

    if (dirty) {
      setConfirm({ kind: "new" });

      return;
    }

    resetQuery();
  };

  const openSaved = (query: SavedVisualQuery) => {
    if (dirty) {
      setConfirm({ kind: "open", query });

      return;
    }

    applySaved(query);
  };

  const addTable = (schema: string, structure: RelationStructure) => {
    if (
      definition.sources.some(
        (source) => source.schema === schema && source.relation === structure.name,
      )
    ) {
      setNotice(`Table "${structure.name}" is already on the canvas.`);

      return;
    }

    const source = {
      id: newId(),
      schema,
      relation: structure.name,
      alias: null,
      position: nextSourcePosition(definition),
    };

    setDefinition((current) => addSource(current, source, structure.columns));
    setSelectedSourceId(source.id);
    setMobilePanel(null);
    setNotice(
      `${structure.name} added with ${structure.columns.length} ${
        structure.columns.length === 1 ? "column" : "columns"
      }.`,
    );
  };

  const save = async () => {
    if (definition.sources.length === 0) {
      setSaveError("Add at least one table before you save the query.");

      return;
    }

    if (generated.error) {
      setSaveError(generated.error);

      return;
    }

    setSaving(true);
    setSaveError(null);

    try {
      const cleanedName = name.trim().slice(0, 100) || UNTITLED_QUERY_NAME;
      const saved = savedId
        ? await updateSavedVisualQuery(connectionId, savedId, {
            name: cleanedName,
            definition,
          })
        : await createSavedVisualQuery(connectionId, {
            name: cleanedName,
            database,
            definition,
          });

      setSavedId(saved.id);
      setName(saved.name);
      setSavedSnapshot(savedSignature(saved));
      await queryClient.invalidateQueries({ queryKey: savedQueryKeys.all(connectionId) });
      setNotice("Query saved.");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "The query could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const run = async () => {
    if (running) {
      return;
    }

    if (definition.sources.length === 0) {
      setSqlTab("sql");
      setNotice("Add a table before you run the query.");

      return;
    }

    if (generated.error) {
      setSqlTab("sql");
      setNotice("Fix the query configuration before you run it.");

      return;
    }

    const nextExecutionId = newId();

    setRunning(true);
    setCancelling(false);
    setExecutionId(nextExecutionId);
    setExecutionError(null);
    setSqlTab("results");

    try {
      const result = await executeVisualQuery(connectionId, database, {
        executionId: nextExecutionId,
        query: definition,
      });

      setResponse(result);
    } catch (error) {
      setResponse(null);
      setExecutionError(toUiError(error));
    } finally {
      setRunning(false);
      setCancelling(false);
      setExecutionId(null);
      await queryClient.invalidateQueries({ queryKey: sqlHistoryKeys.all(connectionId) });
    }
  };

  const cancel = async () => {
    if (!running || !executionId) {
      return;
    }

    setCancelling(true);

    try {
      const result = await cancelSql(connectionId, database, executionId);

      if (!result.cancelled) {
        setNotice("The query finished before the cancel request arrived.");
      }
    } catch (error) {
      setCancelling(false);
      setExecutionError(toUiError(error));
    }
  };

  const resizeBottom = (event: React.PointerEvent) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    const startY = event.clientY;
    const startHeight = bottomHeight;

    const move = (moveEvent: PointerEvent) => {
      setBottomHeight(clamp(startHeight - (moveEvent.clientY - startY), 170, 560));
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  const resizeConfig = (event: React.PointerEvent) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    const startX = event.clientX;
    const startWidth = configWidth;

    const move = (moveEvent: PointerEvent) => {
      setConfigWidth(clamp(startWidth - (moveEvent.clientX - startX), 280, 480));
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  const addedRelations = new Set(
    definition.sources.map((source) => relationKey(source.schema, source.relation)),
  );
  const pagination = paginationLabel(definition);
  const unjoinedCount = Math.max(0, definition.sources.length - 1 - definition.joins.length);

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="bg-card flex h-10 shrink-0 items-center gap-1.5 border-b px-2">
        <div className="flex min-w-0 shrink items-center gap-1.5">
          <Workflow className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden text-xs font-semibold tracking-tight sm:inline">
            Query Builder
          </span>
          <span className="text-muted-foreground hidden max-w-32 truncate text-[11px] lg:inline">
            {connectionName}
          </span>
          <Badge variant="outline" className="max-w-28 truncate font-mono text-[9px]">
            {database}
          </Badge>
        </div>

        <div className="flex min-w-0 items-center gap-1">
          <Input
            aria-label="Query name"
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
            className="h-6 w-28 px-1.5 text-xs sm:w-40"
          />
          {dirty ? (
            <span className="bg-foreground size-1.5 shrink-0 rounded-full" title="Unsaved changes">
              <span className="sr-only">Unsaved changes</span>
            </span>
          ) : null}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-1.5"
          aria-label="Saved queries"
          title="Saved queries"
          onClick={() => setSavedOpen(true)}
        >
          <FolderOpen aria-hidden="true" />
          <span className="hidden lg:inline">Saved</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-1.5"
          aria-label="New visual query"
          title="New visual query"
          onClick={requestNew}
        >
          <FilePlus2 aria-hidden="true" />
          <span className="hidden lg:inline">New</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-1.5"
          aria-label="Save visual query"
          title="Save visual query"
          disabled={saving}
          onClick={() => void save()}
        >
          {saving ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <Save aria-hidden="true" />
          )}
          <span className="hidden md:inline">Save</span>
        </Button>

        {pagination ? (
          <Badge variant="secondary" className="hidden font-mono text-[9px] lg:inline-flex">
            {pagination}
          </Badge>
        ) : null}
        {unjoinedCount > 0 ? (
          <Badge variant="destructive" className="hidden text-[9px] md:inline-flex">
            {unjoinedCount} unjoined
          </Badge>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            type="button"
            size="sm"
            className="h-7"
            aria-label="Run visual query"
            disabled={running || definition.sources.length === 0}
            onClick={() => void run()}
          >
            {running ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Play aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{running ? "Running…" : "Run"}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7"
            aria-label="Cancel visual query"
            disabled={!running || cancelling}
            onClick={() => void cancel()}
          >
            {cancelling ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Square aria-hidden="true" />
            )}
            <span className="hidden lg:inline">{cancelling ? "Cancelling…" : "Cancel"}</span>
          </Button>

          <Button
            type="button"
            variant={mobilePanel === "tables" ? "secondary" : "ghost"}
            size="icon"
            className="size-7 xl:hidden"
            aria-label="Show tables panel"
            onClick={() => setMobilePanel((current) => (current === "tables" ? null : "tables"))}
          >
            <PanelLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant={mobilePanel === "config" ? "secondary" : "ghost"}
            size="icon"
            className="size-7 xl:hidden"
            aria-label="Show configure panel"
            onClick={() => setMobilePanel((current) => (current === "config" ? null : "config"))}
          >
            <PanelRight aria-hidden="true" />
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-1.5"
            aria-label="Close query builder"
            title="Close query builder"
            onClick={requestClose}
          >
            <X aria-hidden="true" />
            <span className="hidden lg:inline">Explorer</span>
          </Button>
        </div>
      </div>

      {saveError ? (
        <p
          role="alert"
          className="text-destructive border-destructive/20 bg-destructive/5 flex shrink-0 items-start gap-1.5 border-b px-3 py-1 text-[11px]"
        >
          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          {saveError}
        </p>
      ) : notice ? (
        <p
          role="status"
          className="text-muted-foreground bg-secondary/40 shrink-0 truncate border-b px-3 py-1 text-[11px]"
        >
          {notice}
        </p>
      ) : null}

      <div className="relative flex min-h-0 flex-1">
        <div
          className={cn(
            "bg-card absolute inset-y-0 left-0 z-30 w-64 shadow-xl xl:static xl:z-auto xl:w-60 xl:shadow-none",
            mobilePanel === "tables" ? "block" : "hidden xl:block",
          )}
        >
          <BuilderTablePicker
            connectionId={connectionId}
            database={database}
            initialSchema={initialSchema}
            addedRelations={addedRelations}
            onAdd={addTable}
            onClose={() => setMobilePanel(null)}
            className="h-full w-full"
          />
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <BuilderCanvas
              definition={definition}
              structures={structures}
              selectedSourceId={selectedSourceId}
              onSelectSource={setSelectedSourceId}
              onMoveSource={(sourceId, position) =>
                update((current) => moveSource(current, sourceId, position))
              }
              onRemoveSource={(sourceId) => {
                update((current) => removeSource(current, sourceId));

                if (selectedSourceId === sourceId) {
                  setSelectedSourceId(null);
                }

                setNotice("Table removed from the canvas.");
              }}
              onToggleColumn={(reference) => update((current) => toggleColumn(current, reference))}
              onRequestTable={() => setMobilePanel("tables")}
              onAutoLayout={() => update((current) => autoLayout(current))}
            />
          </div>

          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize SQL and results panel"
            title="Drag to resize"
            className="bg-border hover:bg-accent h-1 shrink-0 cursor-row-resize"
            onPointerDown={resizeBottom}
          />

          <section
            aria-label="SQL preview and results"
            className="bg-card flex min-h-0 shrink-0 flex-col border-t"
            style={{ height: bottomHeight }}
          >
            <BuilderSqlPanel
              tab={sqlTab}
              onTabChange={setSqlTab}
              sql={generated.sql}
              parameters={generated.parameters}
              generationError={generated.error}
              response={response}
              executionError={executionError}
              database={database}
              onClearResults={() => {
                setResponse(null);
                setExecutionError(null);
              }}
              onOpenSql={() => onOpenSql(generated.sql, generated.parameters.length)}
              onNotice={setNotice}
            />
          </section>
        </div>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize configuration panel"
          title="Drag to resize"
          className="bg-border hover:bg-accent hidden w-1 shrink-0 cursor-col-resize xl:block"
          onPointerDown={resizeConfig}
        />

        <div
          className={cn(
            "bg-card absolute inset-y-0 right-0 z-30 max-w-full shadow-xl xl:static xl:z-auto xl:shadow-none",
            mobilePanel === "config" ? "block" : "hidden xl:block",
          )}
          style={{ width: configWidth }}
        >
          <BuilderConfigPanel
            definition={definition}
            structures={structures}
            update={update}
            tab={configTab}
            onTabChange={setConfigTab}
            onClose={() => setMobilePanel(null)}
            className="h-full w-full"
          />
        </div>
      </div>

      <BuilderSavedDialog
        open={savedOpen}
        connectionId={connectionId}
        database={database}
        onClose={() => setSavedOpen(false)}
        onOpen={openSaved}
        onDeleted={(queryId) => {
          if (savedId === queryId) {
            setSavedId(null);
            setSavedSnapshot(null);
            setNotice("The open query was deleted. Your copy is now unsaved.");
          }
        }}
        onNotice={setNotice}
      />

      {confirm ? (
        <Modal
          open
          onClose={() => setConfirm(null)}
          title={
            confirm.kind === "close"
              ? "Close Query Builder?"
              : confirm.kind === "new"
                ? "Start a new query?"
                : "Open another query?"
          }
          className="max-w-md"
        >
          <p className="text-muted-foreground flex items-start gap-2 text-xs leading-relaxed">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {confirm.kind === "new"
              ? "This visual query has changes that are not saved. Starting a new query discards them."
              : confirm.kind === "close"
                ? "This visual query has changes that are not saved. Closing the builder discards them."
                : `This visual query has changes that are not saved. Opening "${
                    confirm.kind === "open" ? confirm.query.name : ""
                  }" discards them.`}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setConfirm(null)}>
              Keep editing
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => {
                const action = confirm;

                setConfirm(null);

                if (action.kind === "close") {
                  onClose();
                } else if (action.kind === "new") {
                  resetQuery();
                } else {
                  applySaved(action.query);
                }
              }}
            >
              Discard changes
            </Button>
          </div>
        </Modal>
      ) : null}
    </main>
  );
}
