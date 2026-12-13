import { Badge } from "@rowscope/ui/components/badge";
import { Database, Rows3, Table2 } from "lucide-react";

import { ApiStatus } from "@/components/api-status";

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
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

      <div className="flex min-h-0 flex-1">
        <aside className="bg-card hidden w-64 shrink-0 flex-col border-r md:flex">
          <div className="flex h-10 items-center justify-between border-b px-3">
            <h2 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              Connections
            </h2>
            <Badge variant="secondary" className="text-muted-foreground">
              0
            </Badge>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
            <Database className="text-muted-foreground size-5" aria-hidden="true" />
            <p className="text-sm font-medium">No connections yet</p>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Saved PostgreSQL connections will appear here.
            </p>
          </div>

          <div className="border-t px-3 py-3">
            <p className="text-muted-foreground text-[11px] leading-relaxed">
              Connection management arrives in the next milestone.
            </p>
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="bg-card flex h-10 shrink-0 items-center justify-between border-b px-4">
            <span className="text-muted-foreground text-xs">Workspace</span>
            <span className="text-muted-foreground text-xs">No table selected</span>
          </div>

          <section className="flex flex-1 items-center justify-center p-6 sm:p-10">
            <div className="max-w-sm text-center">
              <div className="border-border bg-card mx-auto flex size-10 items-center justify-center rounded-md border">
                <Table2 className="text-muted-foreground size-5" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-base font-semibold tracking-tight">
                Explore your PostgreSQL data
              </h1>
              <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
                Add a connection to browse schemas, inspect table structure, and edit rows without
                writing SQL.
              </p>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
