"use client";

import type { ConnectionSummary } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import { Database, Loader2, Pencil, Plug, Plus, RefreshCw, Trash2, Unplug } from "lucide-react";
import type { ReactNode } from "react";

import { ConnectionStatusDot, connectionStatusLabel } from "./connection-status";

interface ConnectionsSidebarProps {
  connections: ConnectionSummary[];
  isLoading: boolean;
  error: Error | null;
  selectedId: string | null;
  connectingId: string | null;
  disconnectingId: string | null;
  onRetry: () => void;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onEdit: (connection: ConnectionSummary) => void;
  onDelete: (connection: ConnectionSummary) => void;
  onConnect: (connection: ConnectionSummary) => void;
  onDisconnect: (connection: ConnectionSummary) => void;
  /** Database tree for the selected, connected connection. */
  explorer?: { connectionId: string; node: ReactNode };
}

function ConnectionRow({
  connection,
  selected,
  connecting,
  disconnecting,
  onSelect,
  onEdit,
  onDelete,
  onConnect,
  onDisconnect,
}: {
  connection: ConnectionSummary;
  selected: boolean;
  connecting: boolean;
  disconnecting: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  const busy = connection.status === "connecting" || connection.status === "disconnecting";
  const connected = connection.status === "connected";
  const statusLabel = connectionStatusLabel(connection.status);

  return (
    <div
      className={cn(
        "group border-border rounded-md border transition-colors",
        selected ? "bg-secondary border-border" : "hover:bg-secondary/60 border-transparent",
      )}
    >
      <div className="flex items-start gap-1 p-2">
        <button
          type="button"
          onClick={onSelect}
          aria-current={selected ? "true" : undefined}
          className="focus-visible:ring-ring min-w-0 flex-1 rounded-sm px-1 py-0.5 text-left focus-visible:ring-2 focus-visible:outline-none"
        >
          <span className="flex items-center gap-1.5">
            <ConnectionStatusDot status={connection.status} />
            <span className="truncate text-sm font-medium">{connection.name}</span>
          </span>
          <span className="text-muted-foreground mt-0.5 block truncate font-mono text-[11px]">
            {connection.host}:{connection.port}/{connection.database}
          </span>
          <span
            className={cn(
              "mt-1 flex items-center gap-1 text-[11px]",
              connection.status === "error" ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {busy ? <Loader2 className="size-2.5 animate-spin" aria-hidden="true" /> : null}
            <span className="truncate">
              {statusLabel}
              {connection.status === "error" && connection.lastError
                ? `: ${connection.lastError}`
                : ""}
            </span>
          </span>
        </button>

        <div className="flex shrink-0 items-center opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-foreground size-6"
            aria-label={connected ? `Disconnect ${connection.name}` : `Connect ${connection.name}`}
            title={connected ? "Disconnect" : "Connect"}
            disabled={busy || connecting || disconnecting}
            onClick={connected ? onDisconnect : onConnect}
          >
            {connecting || disconnecting ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : connected ? (
              <Unplug aria-hidden="true" />
            ) : (
              <Plug aria-hidden="true" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-foreground size-6"
            aria-label={`Edit ${connection.name}`}
            title="Edit"
            onClick={onEdit}
          >
            <Pencil aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-destructive size-6"
            aria-label={`Delete ${connection.name}`}
            title="Delete"
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ConnectionsSidebar({
  connections,
  isLoading,
  error,
  selectedId,
  connectingId,
  disconnectingId,
  onRetry,
  onSelect,
  onAdd,
  onEdit,
  onDelete,
  onConnect,
  onDisconnect,
  explorer,
}: ConnectionsSidebarProps) {
  return (
    <aside className="bg-card flex w-full shrink-0 flex-col border-b md:w-72 md:border-r md:border-b-0">
      <div className="flex h-10 items-center justify-between gap-2 border-b px-3">
        <div className="flex items-center gap-2">
          <h2 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            Connections
          </h2>
          <Badge variant="secondary" className="text-muted-foreground tabular-nums">
            {connections.length}
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6"
          onClick={onAdd}
          aria-label="Add connection"
          title="Add connection"
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>

      <div className="max-h-72 min-h-0 flex-1 overflow-y-auto p-2 md:max-h-none">
        {isLoading ? (
          <div className="text-muted-foreground flex items-center justify-center gap-2 px-4 py-10 text-xs">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            Loading connections…
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <p className="text-sm font-medium">Could not load connections</p>
            <p className="text-muted-foreground text-xs leading-relaxed">{error.message}</p>
            <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
              <RefreshCw aria-hidden="true" />
              Retry
            </Button>
          </div>
        ) : connections.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
            <Database className="text-muted-foreground size-5" aria-hidden="true" />
            <p className="text-sm font-medium">No connections yet</p>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Add a PostgreSQL connection to get started.
            </p>
            <Button type="button" variant="secondary" size="sm" className="mt-1" onClick={onAdd}>
              <Plus aria-hidden="true" />
              Add connection
            </Button>
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5" aria-label="Saved connections">
            {connections.map((connection) => (
              <li key={connection.id} className="flex flex-col gap-1">
                <ConnectionRow
                  connection={connection}
                  selected={selectedId === connection.id}
                  connecting={connectingId === connection.id}
                  disconnecting={disconnectingId === connection.id}
                  onSelect={() => onSelect(connection.id)}
                  onEdit={() => onEdit(connection)}
                  onDelete={() => onDelete(connection)}
                  onConnect={() => onConnect(connection)}
                  onDisconnect={() => onDisconnect(connection)}
                />
                {explorer?.connectionId === connection.id ? explorer.node : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="text-muted-foreground hidden border-t px-3 py-2 text-[11px] leading-relaxed md:block">
        Passwords are stored in your system credential store, never in the project database.
      </div>
    </aside>
  );
}
