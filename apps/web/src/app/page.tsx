import { Badge } from "@rowscope/ui/components/badge";
import { Rows3 } from "lucide-react";

import { ApiStatus } from "@/components/api-status";
import { ConnectionWorkspace } from "@/components/connections/connection-workspace";

export default function HomePage() {
  return (
    <div className="bg-background flex h-dvh flex-col overflow-hidden">
      <header className="bg-card flex h-12 shrink-0 items-center justify-between border-b px-3 sm:px-4">
        <div className="flex items-center gap-2.5">
          <span className="bg-accent text-accent-foreground flex size-7 items-center justify-center rounded-md">
            <Rows3 className="size-4" aria-hidden="true" />
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold tracking-tight">RowScope</span>
            <span className="text-muted-foreground hidden text-xs sm:inline">PostgreSQL</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="outline" className="hidden sm:inline-flex">
            Local
          </Badge>
          <ApiStatus />
        </div>
      </header>

      <ConnectionWorkspace />
    </div>
  );
}
