"use client";

import type { ConnectionSummary } from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, Plus } from "lucide-react";
import { useState } from "react";

import { QueryBuilderWorkspace } from "@/components/builder/query-builder-workspace";
import { ExplorerPanel } from "@/components/explorer/explorer-panel";
import { ExplorerTree } from "@/components/explorer/explorer-tree";
import { SqlWorkspace } from "@/components/sql/sql-workspace";
import {
  connectConnection,
  deleteConnection,
  disconnectConnection,
  fetchConnections,
} from "@/lib/api";
import { EMPTY_SELECTION, explorerKeys, type ExplorerSelection } from "@/lib/explorer";

import { ConnectionDetails } from "./connection-details";
import { ConnectionFormDialog } from "./connection-form-dialog";
import { ConnectionsSidebar } from "./connections-sidebar";
import { DeleteConnectionDialog } from "./delete-connection-dialog";

type FormState = { mode: "create" } | { mode: "edit"; connection: ConnectionSummary };

export function ConnectionWorkspace() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selection, setSelection] = useState<ExplorerSelection>(EMPTY_SELECTION);
  const [includeSystemSchemas, setIncludeSystemSchemas] = useState(false);
  const [sqlTarget, setSqlTarget] = useState<{
    database: string;
    sql?: string;
    notice?: string;
  } | null>(null);
  const [builderDatabase, setBuilderDatabase] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConnectionSummary | null>(null);

  const connectionsQuery = useQuery({
    queryKey: ["connections"],
    queryFn: ({ signal }) => fetchConnections(signal),
  });

  const connections = connectionsQuery.data ?? [];
  const selected = connections.find((connection) => connection.id === selectedId) ?? null;

  const invalidateConnections = () => queryClient.invalidateQueries({ queryKey: ["connections"] });

  /**
   * Metadata belongs to an active pool. Drop every cached level when the pool
   * goes away so a later connection cannot render metadata from a previous one.
   */
  const dropExplorerCache = (connectionId: string) => {
    queryClient.removeQueries({ queryKey: explorerKeys.all(connectionId) });
  };

  const resetExplorerState = () => {
    setSelection(EMPTY_SELECTION);
    setIncludeSystemSchemas(false);
    setSqlTarget(null);
    setBuilderDatabase(null);
  };

  const connectMutation = useMutation({
    mutationFn: connectConnection,
    onSettled: async () => {
      await invalidateConnections();
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: disconnectConnection,
    onSettled: async (_result, _error, id) => {
      // Refresh the status first so the mounted tree stops querying before the
      // cache is dropped. Otherwise an active observer would refetch a closed pool.
      await invalidateConnections();
      dropExplorerCache(id);

      if (selectedId === id) {
        resetExplorerState();
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteConnection,
    onSuccess: (_result, id) => {
      if (selectedId === id) {
        setSelectedId(null);
        resetExplorerState();
      }

      setDeleteTarget(null);
    },
    onSettled: async (_result, _error, id) => {
      await invalidateConnections();
      dropExplorerCache(id);
    },
  });

  const resetActionState = () => {
    connectMutation.reset();
    disconnectMutation.reset();
  };

  const selectConnection = (id: string | null) => {
    resetActionState();

    if (id !== selectedId) {
      resetExplorerState();
    }

    setSelectedId(id);
  };

  const connectingId = connectMutation.isPending ? (connectMutation.variables ?? null) : null;
  const disconnectingId = disconnectMutation.isPending
    ? (disconnectMutation.variables ?? null)
    : null;

  const selectedAction: "connect" | "disconnect" | null = selected
    ? connectMutation.isPending && connectMutation.variables === selected.id
      ? "connect"
      : disconnectMutation.isPending && disconnectMutation.variables === selected.id
        ? "disconnect"
        : null
    : null;

  const selectedActionError = selected
    ? connectMutation.variables === selected.id
      ? connectMutation.error
      : disconnectMutation.variables === selected.id
        ? disconnectMutation.error
        : null
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <ConnectionsSidebar
        connections={connections}
        isLoading={connectionsQuery.isPending}
        error={connectionsQuery.error}
        selectedId={selectedId}
        connectingId={connectingId}
        disconnectingId={disconnectingId}
        onRetry={() => void connectionsQuery.refetch()}
        onSelect={selectConnection}
        onAdd={() => {
          resetActionState();
          setFormState({ mode: "create" });
        }}
        onEdit={(connection) => {
          resetActionState();
          setFormState({ mode: "edit", connection });
        }}
        onDelete={setDeleteTarget}
        onConnect={(connection) => connectMutation.mutate(connection.id)}
        onDisconnect={(connection) => disconnectMutation.mutate(connection.id)}
        explorer={
          selected && selected.status === "connected"
            ? {
                connectionId: selected.id,
                node: (
                  <ExplorerTree
                    connection={selected}
                    selection={selection}
                    includeSystem={includeSystemSchemas}
                    onToggleSystemSchemas={setIncludeSystemSchemas}
                    onSelect={setSelection}
                  />
                ),
              }
            : undefined
        }
      />

      {selected ? (
        selected.status === "connected" ? (
          builderDatabase !== null ? (
            <QueryBuilderWorkspace
              key={`builder:${selected.id}:${builderDatabase}`}
              connectionId={selected.id}
              connectionName={selected.name}
              database={builderDatabase}
              initialSchema={selection.database === builderDatabase ? selection.schema : null}
              onClose={() => setBuilderDatabase(null)}
              onOpenSql={(sql, parameterCount) => {
                setBuilderDatabase(null);
                setSqlTarget({
                  database: builderDatabase,
                  sql,
                  notice:
                    parameterCount > 0
                      ? `Generated SQL uses ${parameterCount} bound ${
                          parameterCount === 1 ? "value" : "values"
                        }. Replace the placeholders to run it here; the Query Builder can run it with values bound.`
                      : "Generated SQL opened from the Query Builder.",
                });
              }}
            />
          ) : sqlTarget !== null ? (
            <SqlWorkspace
              key={`${selected.id}:${sqlTarget.database}:${sqlTarget.sql ? "seed" : "empty"}`}
              connectionId={selected.id}
              connectionName={selected.name}
              database={sqlTarget.database}
              initialSql={sqlTarget.sql}
              initialNotice={sqlTarget.notice}
              onClose={() => setSqlTarget(null)}
            />
          ) : (
            <ExplorerPanel
              connection={selected}
              selection={selection}
              includeSystem={includeSystemSchemas}
              onToggleSystemSchemas={setIncludeSystemSchemas}
              onSelect={setSelection}
              onOpenSql={() => setSqlTarget({ database: selection.database ?? selected.database })}
              onOpenBuilder={() => setBuilderDatabase(selection.database ?? selected.database)}
            />
          )
        ) : (
          <main className="flex min-w-0 flex-1 flex-col">
            <div className="bg-card flex h-10 shrink-0 items-center justify-between gap-3 border-b px-4">
              <span className="text-muted-foreground text-xs">Connection manager</span>
              <span className="text-muted-foreground truncate text-xs">{selected.name}</span>
            </div>

            <section className="flex flex-1 items-start justify-center overflow-y-auto p-6 sm:p-10">
              <ConnectionDetails
                connection={selected}
                pendingAction={selectedAction}
                actionError={selectedActionError}
                onConnect={() => connectMutation.mutate(selected.id)}
                onDisconnect={() => disconnectMutation.mutate(selected.id)}
                onEdit={() => {
                  resetActionState();
                  setFormState({ mode: "edit", connection: selected });
                }}
                onDelete={() => setDeleteTarget(selected)}
              />
            </section>
          </main>
        )
      ) : (
        <main className="flex min-w-0 flex-1 flex-col">
          <section className="flex flex-1 items-start justify-center overflow-y-auto p-6 sm:p-10">
            <div className="my-auto max-w-sm text-center">
              <div className="border-border bg-card mx-auto flex size-10 items-center justify-center rounded-md border">
                <Database className="text-muted-foreground size-5" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-base font-semibold tracking-tight">
                Manage PostgreSQL connections
              </h1>
              <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
                Save local, remote, or cloud PostgreSQL connections. Test them before saving, then
                connect to explore their databases.
              </p>
              <Button
                type="button"
                className="mt-4"
                onClick={() => setFormState({ mode: "create" })}
              >
                <Plus aria-hidden="true" />
                Add connection
              </Button>
            </div>
          </section>
        </main>
      )}

      {formState ? (
        <ConnectionFormDialog
          connection={formState.mode === "edit" ? formState.connection : null}
          onClose={() => setFormState(null)}
          onSaved={(saved) => {
            setFormState(null);
            resetActionState();
            dropExplorerCache(saved.id);
            resetExplorerState();
            setSelectedId(saved.id);
            void invalidateConnections();
          }}
        />
      ) : null}

      {deleteTarget ? (
        <DeleteConnectionDialog
          connection={deleteTarget}
          pending={deleteMutation.isPending}
          error={deleteMutation.error}
          onClose={() => {
            if (!deleteMutation.isPending) {
              setDeleteTarget(null);
              deleteMutation.reset();
            }
          }}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        />
      ) : null}
    </div>
  );
}
