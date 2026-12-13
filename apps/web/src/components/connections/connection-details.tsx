"use client";

import type { ConnectionSummary } from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import { Loader2, Pencil, Plug, Store, Trash2, TriangleAlert, Unplug } from "lucide-react";

import { ConnectionStatusBadge } from "./connection-status";

function DetailRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-[11px] tracking-wide uppercase">{label}</dt>
      <dd className={cn("truncate text-sm", mono && "font-mono text-[13px]")}>{value}</dd>
    </div>
  );
}

interface ConnectionDetailsProps {
  connection: ConnectionSummary;
  pendingAction: "connect" | "disconnect" | null;
  actionError: unknown;
  onConnect: () => void;
  onDisconnect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function ConnectionDetails({
  connection,
  pendingAction,
  actionError,
  onConnect,
  onDisconnect,
  onEdit,
  onDelete,
}: ConnectionDetailsProps) {
  const connected = connection.status === "connected";
  const busy = connection.status === "connecting" || connection.status === "disconnecting";
  const actionMessage = actionError instanceof Error ? actionError.message : null;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-base font-semibold tracking-tight">{connection.name}</h1>
            <ConnectionStatusBadge status={connection.status} />
          </div>
          <p className="text-muted-foreground mt-1 font-mono text-xs">
            {connection.username}@{connection.host}:{connection.port}/{connection.database}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {connected ? (
            <Button type="button" variant="secondary" onClick={onDisconnect} disabled={busy}>
              {pendingAction === "disconnect" ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Unplug aria-hidden="true" />
              )}
              Disconnect
            </Button>
          ) : (
            <Button type="button" onClick={onConnect} disabled={busy}>
              {pendingAction === "connect" ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Plug aria-hidden="true" />
              )}
              Connect
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onEdit} disabled={busy}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground hover:text-destructive"
            onClick={onDelete}
            disabled={busy}
          >
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        </div>
      </div>

      {connection.status === "error" && connection.lastError ? (
        <div
          role="alert"
          className="border-destructive/30 bg-destructive/5 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-relaxed"
        >
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{connection.lastError}</span>
        </div>
      ) : null}

      {actionMessage ? (
        <div
          role="alert"
          className="border-destructive/30 bg-destructive/5 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-relaxed"
        >
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span className="whitespace-pre-line">{actionMessage}</span>
        </div>
      ) : null}

      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 rounded-md border p-4 sm:grid-cols-2">
        <DetailRow label="Host" value={connection.host} mono />
        <DetailRow label="Port" value={String(connection.port)} mono />
        <DetailRow label="Database" value={connection.database} mono />
        <DetailRow label="Username" value={connection.username} mono />
        <DetailRow label="SSL mode" value={connection.sslMode} mono />
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground text-[11px] tracking-wide uppercase">Password</dt>
          <dd className="flex items-center gap-1.5 text-sm">
            <Store className="text-muted-foreground size-3.5" aria-hidden="true" />
            {connection.hasPassword ? "Stored in system credential store" : "No password stored"}
          </dd>
        </div>
      </dl>

      {connected ? (
        <p className="text-muted-foreground text-xs leading-relaxed">
          Connected and verified. The active pool is managed by the RowScope API.
        </p>
      ) : null}
    </div>
  );
}
