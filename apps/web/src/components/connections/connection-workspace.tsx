"use client";

import type { ConnectionSummary } from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, Plus } from "lucide-react";
import { useState } from "react";

import {
  connectConnection,
  deleteConnection,
  disconnectConnection,
  fetchConnections,
} from "@/lib/api";

import { ConnectionDetails } from "./connection-details";
import { ConnectionFormDialog } from "./connection-form-dialog";
import { ConnectionsSidebar } from "./connections-sidebar";
import { DeleteConnectionDialog } from "./delete-connection-dialog";

type FormState = { mode: "create" } | { mode: "edit"; connection: ConnectionSummary };

export function ConnectionWorkspace() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConnectionSummary | null>(null);

  const connectionsQuery = useQuery({
    queryKey: ["connections"],
    queryFn: ({ signal }) => fetchConnections(signal),
  });

  const connections = connectionsQuery.data ?? [];
  const selected = connections.find((connection) => connection.id === selectedId) ?? null;

  const invalidateConnections = () => queryClient.invalidateQueries({ queryKey: ["connections"] });

  const connectMutation = useMutation({
    mutationFn: connectConnection,
    onSettled: invalidateConnections,
  });

  const disconnectMutation = useMutation({
    mutationFn: disconnectConnection,
    onSettled: invalidateConnections,
  });

  const deleteMutation = useMutation({
    mutationFn: deleteConnection,
    onSuccess: (_result, id) => {
      if (selectedId === id) {
        setSelectedId(null);
      }

      setDeleteTarget(null);
    },
    onSettled: invalidateConnections,
  });

  const resetActionState = () => {
    connectMutation.reset();
    disconnectMutation.reset();
  };

  const selectConnection = (id: string | null) => {
    resetActionState();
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
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="bg-card flex h-10 shrink-0 items-center justify-between gap-3 border-b px-4">
          <span className="text-muted-foreground text-xs">Connection manager</span>
          <span className="text-muted-foreground truncate text-xs">
            {selected ? selected.name : "No connection selected"}
          </span>
        </div>

        <section className="flex flex-1 items-start justify-center overflow-y-auto p-6 sm:p-10">
          {selected ? (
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
          ) : (
            <div className="my-auto max-w-sm text-center">
              <div className="border-border bg-card mx-auto flex size-10 items-center justify-center rounded-md border">
                <Database className="text-muted-foreground size-5" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-base font-semibold tracking-tight">
                Manage PostgreSQL connections
              </h1>
              <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
                Save local, remote, or cloud PostgreSQL connections. Test them before saving, then
                connect with a verified pool.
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
          )}
        </section>
      </main>

      {formState ? (
        <ConnectionFormDialog
          connection={formState.mode === "edit" ? formState.connection : null}
          onClose={() => setFormState(null)}
          onSaved={(saved) => {
            setFormState(null);
            resetActionState();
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
