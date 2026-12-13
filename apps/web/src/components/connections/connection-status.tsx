import type { ConnectionStatus } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { cn } from "@rowscope/ui/lib/utils";
import { Loader2 } from "lucide-react";

const STATUS_LABELS: Record<ConnectionStatus, string> = {
  disconnected: "Disconnected",
  connecting: "Connecting",
  connected: "Connected",
  disconnecting: "Disconnecting",
  error: "Error",
};

const STATUS_DOT_CLASSES: Record<ConnectionStatus, string> = {
  disconnected: "border-border bg-card",
  connecting: "bg-muted-foreground/40 animate-pulse",
  connected: "bg-accent ring-accent/40 ring-2",
  disconnecting: "bg-muted-foreground/40 animate-pulse",
  error: "bg-destructive",
};

export function connectionStatusLabel(status: ConnectionStatus): string {
  return STATUS_LABELS[status];
}

export function ConnectionStatusDot({
  status,
  className,
}: {
  status: ConnectionStatus;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT_CLASSES[status], className)}
    />
  );
}

export function ConnectionStatusBadge({
  status,
  className,
}: {
  status: ConnectionStatus;
  className?: string;
}) {
  const busy = status === "connecting" || status === "disconnecting";

  return (
    <Badge
      variant={status === "connected" ? "accent" : status === "error" ? "destructive" : "outline"}
      className={cn("gap-1", className)}
    >
      {busy ? (
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
      ) : (
        <ConnectionStatusDot status={status} />
      )}
      {STATUS_LABELS[status]}
    </Badge>
  );
}
