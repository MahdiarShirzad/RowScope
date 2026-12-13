"use client";

import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";

import { fetchHealth } from "@/lib/api";

export function ApiStatus() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => fetchHealth(signal),
  });

  const state = health.isPending ? "checking" : health.isError ? "offline" : "online";

  return (
    <div className="flex items-center gap-1.5" role="status" aria-live="polite">
      <span className="text-muted-foreground hidden text-xs sm:inline">
        {state === "checking"
          ? "Checking API"
          : state === "offline"
            ? "API offline"
            : "API healthy"}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          state === "checking" && "bg-muted-foreground/40",
          state === "online" && "bg-accent ring-accent/40 ring-2",
          state === "offline" && "bg-destructive",
        )}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-muted-foreground size-6"
        aria-label="Refresh API status"
        title={
          state === "offline"
            ? "The RowScope API is not reachable. Start it with pnpm dev:api."
            : "Refresh API status"
        }
        onClick={() => void health.refetch()}
        disabled={health.isFetching}
      >
        <RefreshCw className={cn("size-3.5", health.isFetching && "animate-spin")} />
      </Button>
    </div>
  );
}
