"use client";

import type {
  RelationStructure,
  VisualColumnRef,
  VisualQueryDefinition,
  VisualSource,
} from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { cn } from "@rowscope/ui/lib/utils";
import {
  KeyRound,
  LayoutGrid,
  Link2,
  Loader2,
  Maximize2,
  Minus,
  Plus,
  Table2,
  TriangleAlert,
  X,
} from "lucide-react";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { isColumnSelected, joinTypeLabel, joinedSourceIds } from "@/lib/builder";

const NODE_WIDTH = 260;
const HEADER_HEIGHT = 34;
const ROW_HEIGHT = 22;
const VISIBLE_ROWS = 10;
const WORLD_WIDTH = 4000;
const WORLD_HEIGHT = 3000;
const MIN_ZOOM = 0.35;
const MAX_ZOOM = 1.8;

interface Transform {
  x: number;
  y: number;
  zoom: number;
}

export interface BuilderCanvasProps {
  definition: VisualQueryDefinition;
  structures: Record<string, RelationStructure | undefined>;
  selectedSourceId: string | null;
  onSelectSource: (sourceId: string) => void;
  onMoveSource: (sourceId: string, position: { x: number; y: number }) => void;
  onRemoveSource: (sourceId: string) => void;
  onToggleColumn: (reference: VisualColumnRef) => void;
  onRequestTable: () => void;
  onAutoLayout: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function nodeHeight(structure: RelationStructure | undefined): number {
  if (!structure) {
    return 82;
  }

  return HEADER_HEIGHT + Math.min(structure.columns.length, VISIBLE_ROWS) * ROW_HEIGHT + 34;
}

function curve(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const direction = to.x >= from.x ? 1 : -1;
  const bend = Math.max(50, Math.abs(to.x - from.x) / 2);

  return `M ${from.x} ${from.y} C ${from.x + bend * direction} ${from.y}, ${
    to.x - bend * direction
  } ${to.y}, ${to.x} ${to.y}`;
}

function linkAnchors(
  from: VisualSource,
  to: VisualSource,
  structures: Record<string, RelationStructure | undefined>,
): { start: { x: number; y: number }; end: { x: number; y: number } } {
  const forward = to.position.x >= from.position.x;
  const fromHeight = nodeHeight(structures[from.id]);
  const toHeight = nodeHeight(structures[to.id]);

  return {
    start: {
      x: from.position.x + (forward ? NODE_WIDTH : 0),
      y: from.position.y + fromHeight / 2,
    },
    end: {
      x: to.position.x + (forward ? 0 : NODE_WIDTH),
      y: to.position.y + toHeight / 2,
    },
  };
}

function pairKey(first: string, second: string): string {
  return [first, second].sort().join("\u0000");
}

interface Edge {
  key: string;
  start: { x: number; y: number };
  end: { x: number; y: number };
  label: string;
  kind: "join" | "foreign-key";
  title: string;
}

function buildEdges(
  definition: VisualQueryDefinition,
  structures: Record<string, RelationStructure | undefined>,
): Edge[] {
  const edges: Edge[] = [];
  const joinedPairs = new Set(
    definition.joins.map((join) => pairKey(join.leftSourceId, join.rightSourceId)),
  );
  const sources = new Map(definition.sources.map((source) => [source.id, source]));

  for (const join of definition.joins) {
    const left = sources.get(join.leftSourceId);
    const right = sources.get(join.rightSourceId);

    if (!left || !right) {
      continue;
    }

    const anchors = linkAnchors(left, right, structures);

    edges.push({
      key: `join-${join.id}`,
      start: anchors.start,
      end: anchors.end,
      label: joinTypeLabel(join.type).replace(" JOIN", ""),
      kind: "join",
      title: `${joinTypeLabel(join.type)}${
        join.conditions.length > 0
          ? `: ${join.conditions.map((condition) => `${condition.left.column} = ${condition.right.column}`).join(", ")}`
          : ""
      }`,
    });
  }

  for (const source of definition.sources) {
    for (const other of definition.sources) {
      if (source.id >= other.id || joinedPairs.has(pairKey(source.id, other.id))) {
        continue;
      }

      const forward = (structures[source.id]?.foreignKeys ?? []).find(
        (foreignKey) =>
          foreignKey.referencedSchema === other.schema &&
          foreignKey.referencedRelation === other.relation,
      );
      const backward = (structures[other.id]?.foreignKeys ?? []).find(
        (foreignKey) =>
          foreignKey.referencedSchema === source.schema &&
          foreignKey.referencedRelation === source.relation,
      );
      const relationship = forward ?? backward;

      if (!relationship) {
        continue;
      }

      const anchors = linkAnchors(source, other, structures);

      edges.push({
        key: `fk-${source.id}-${other.id}-${relationship.name}`,
        start: anchors.start,
        end: anchors.end,
        label: "FK",
        kind: "foreign-key",
        title: `Foreign key ${relationship.name}: ${relationship.sourceColumns.join(", ")} → ${relationship.referencedColumns.join(", ")}`,
      });
    }
  }

  return edges;
}

export function BuilderCanvas({
  definition,
  structures,
  selectedSourceId,
  onSelectSource,
  onMoveSource,
  onRemoveSource,
  onToggleColumn,
  onRequestTable,
  onAutoLayout,
}: BuilderCanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState<Transform>({ x: 24, y: 24, zoom: 1 });
  const joined = joinedSourceIds(definition);
  const edges = buildEdges(definition, structures);

  const zoomAround = (nextZoom: number, clientX?: number, clientY?: number) => {
    setTransform((current) => {
      const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
      const rect = host.current?.getBoundingClientRect();

      if (!rect || rect.width === 0 || clientX === undefined || clientY === undefined) {
        return { ...current, zoom };
      }

      const px = clientX - rect.left;
      const py = clientY - rect.top;

      return {
        zoom,
        x: px - ((px - current.x) * zoom) / current.zoom,
        y: py - ((py - current.y) * zoom) / current.zoom,
      };
    });
  };

  const fit = () => {
    const rect = host.current?.getBoundingClientRect();

    if (!rect || rect.width === 0 || definition.sources.length === 0) {
      setTransform({ x: 24, y: 24, zoom: 1 });

      return;
    }

    const minX = Math.min(...definition.sources.map((source) => source.position.x));
    const minY = Math.min(...definition.sources.map((source) => source.position.y));
    const maxX = Math.max(...definition.sources.map((source) => source.position.x + NODE_WIDTH));
    const maxY = Math.max(
      ...definition.sources.map((source) => source.position.y + nodeHeight(structures[source.id])),
    );
    const zoom = clamp(
      Math.min((rect.width - 96) / (maxX - minX), (rect.height - 96) / (maxY - minY), 1.2),
      MIN_ZOOM,
      MAX_ZOOM,
    );

    setTransform({
      zoom,
      x: (rect.width - (maxX - minX) * zoom) / 2 - minX * zoom,
      y: (rect.height - (maxY - minY) * zoom) / 2 - minY * zoom,
    });
  };

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }

    const target = event.target as HTMLElement;

    if (target.closest("[data-builder-node]") || target.closest("button")) {
      return;
    }

    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const start = { ...transform };

    const move = (moveEvent: PointerEvent) => {
      setTransform({
        ...start,
        x: start.x + moveEvent.clientX - startX,
        y: start.y + moveEvent.clientY - startY,
      });
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  const startDrag = (event: ReactPointerEvent<HTMLElement>, source: VisualSource) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    onSelectSource(source.id);

    const startX = event.clientX;
    const startY = event.clientY;
    const origin = { ...source.position };

    const move = (moveEvent: PointerEvent) => {
      onMoveSource(source.id, {
        x: origin.x + (moveEvent.clientX - startX) / transform.zoom,
        y: origin.y + (moveEvent.clientY - startY) / transform.zoom,
      });
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  return (
    <div
      ref={host}
      data-testid="builder-canvas"
      aria-label="Query canvas"
      className="bg-card relative h-full min-h-0 w-full touch-none overflow-hidden select-none"
      style={{
        backgroundImage:
          "linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to bottom, var(--border) 1px, transparent 1px)",
        backgroundSize: "24px 24px",
        backgroundPosition: `${transform.x}px ${transform.y}px`,
        cursor: "grab",
      }}
      onPointerDown={startPan}
      onWheel={(event) => {
        event.preventDefault();
        zoomAround(transform.zoom * Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
      }}
    >
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          width: WORLD_WIDTH,
          height: WORLD_HEIGHT,
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.zoom})`,
        }}
      >
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 overflow-visible"
          width={WORLD_WIDTH}
          height={WORLD_HEIGHT}
        >
          {edges.map((edge) => (
            <g key={edge.key}>
              <path
                d={curve(edge.start, edge.end)}
                fill="none"
                stroke={edge.kind === "join" ? "var(--foreground)" : "var(--muted-foreground)"}
                strokeWidth={edge.kind === "join" ? 1.5 : 1}
                strokeDasharray={edge.kind === "join" ? undefined : "5 5"}
                opacity={edge.kind === "join" ? 0.8 : 0.5}
              >
                <title>{edge.title}</title>
              </path>
              <g
                transform={`translate(${(edge.start.x + edge.end.x) / 2}, ${
                  (edge.start.y + edge.end.y) / 2
                })`}
              >
                <rect
                  x={-Math.max(18, edge.label.length * 4.2)}
                  y={-9}
                  width={Math.max(36, edge.label.length * 8.4)}
                  height={18}
                  rx={4}
                  fill="var(--card)"
                  stroke={edge.kind === "join" ? "var(--border)" : "transparent"}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={9}
                  fontFamily="ui-monospace, monospace"
                  fill={edge.kind === "join" ? "var(--foreground)" : "var(--muted-foreground)"}
                >
                  {edge.label}
                </text>
              </g>
            </g>
          ))}
        </svg>

        {definition.sources.map((source) => {
          const structure = structures[source.id];
          const height = nodeHeight(structure);
          const isJoined = joined.has(source.id);
          const foreignKeyColumns = new Set(
            (structure?.foreignKeys ?? []).flatMap((foreignKey) => foreignKey.sourceColumns),
          );

          return (
            <div
              key={source.id}
              data-builder-node
              data-testid={`builder-node-${source.id}`}
              role="group"
              aria-label={`Table ${source.schema}.${source.relation}`}
              className={cn(
                "bg-card absolute flex flex-col overflow-hidden rounded-md border shadow-sm",
                selectedSourceId === source.id
                  ? "border-foreground ring-foreground/15 ring-2"
                  : "border-border",
              )}
              style={{
                width: NODE_WIDTH,
                height,
                transform: `translate(${source.position.x}px, ${source.position.y}px)`,
              }}
            >
              <div
                data-testid={`builder-node-header-${source.id}`}
                className="bg-secondary/70 flex h-[34px] shrink-0 cursor-move items-center gap-1.5 border-b px-2"
                onPointerDown={(event) => startDrag(event, source)}
                onDoubleClick={() => onSelectSource(source.id)}
              >
                <Table2 className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate text-xs font-semibold">{source.relation}</span>
                {source.alias ? (
                  <span className="text-muted-foreground shrink-0 font-mono text-[10px]">
                    {source.alias}
                  </span>
                ) : null}
                {!isJoined ? (
                  <span title="This table is not joined to the query">
                    <TriangleAlert
                      className="text-destructive size-3 shrink-0"
                      aria-hidden="true"
                    />
                  </span>
                ) : null}
                <span className="text-muted-foreground ml-auto shrink-0 truncate text-[10px]">
                  {source.schema}
                </span>
                <button
                  type="button"
                  aria-label={`Remove table ${source.schema}.${source.relation}`}
                  title="Remove table"
                  onClick={() => onRemoveSource(source.id)}
                  className="text-muted-foreground hover:text-destructive hover:bg-card focus-visible:ring-ring -mr-1 flex size-5 shrink-0 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              </div>

              {structure ? (
                <div className="min-h-0 flex-1 overflow-y-auto py-0.5">
                  {structure.columns.map((column) => {
                    const reference = { sourceId: source.id, column: column.name };
                    const selected = isColumnSelected(definition, reference);

                    return (
                      <button
                        key={column.name}
                        type="button"
                        aria-label={`${selected ? "Deselect" : "Select"} ${source.relation}.${column.name}`}
                        aria-pressed={selected}
                        title={`${column.dataType}${selected ? " · selected" : ""}`}
                        onClick={() => onToggleColumn(reference)}
                        className={cn(
                          "hover:bg-secondary/70 focus-visible:ring-ring flex h-[22px] w-full items-center gap-1.5 px-2 text-left text-[11px] focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset",
                          selected ? "bg-accent/20" : "",
                        )}
                      >
                        <span className="flex w-3 shrink-0 justify-center">
                          {column.isPrimaryKey ? (
                            <KeyRound
                              className="text-foreground size-2.5"
                              aria-label="Primary key"
                            />
                          ) : foreignKeyColumns.has(column.name) ? (
                            <Link2
                              className="text-muted-foreground size-2.5"
                              aria-label="Foreign key"
                            />
                          ) : null}
                        </span>
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate font-mono",
                            selected ? "text-foreground" : "text-foreground/80",
                          )}
                        >
                          {column.name}
                        </span>
                        <span className="text-muted-foreground max-w-[92px] shrink-0 truncate text-[9px]">
                          {column.dataType}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-muted-foreground flex flex-1 items-center gap-1.5 px-2 text-[11px]">
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  Loading columns…
                </p>
              )}

              <div className="text-muted-foreground flex h-[20px] shrink-0 items-center justify-between border-t px-2 text-[9px]">
                <span>{structure ? `${structure.columns.length} columns` : "Metadata"}</span>
                {structure && structure.primaryKey ? (
                  <span className="truncate font-mono">
                    PK {structure.primaryKey.columns.join(", ")}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {definition.sources.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="bg-card pointer-events-auto max-w-xs rounded-md border p-4 text-center shadow-sm">
            <Table2 className="text-muted-foreground mx-auto size-5" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium">Start with a table</p>
            <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
              Add tables, choose columns, then connect them with joins. RowScope discovers foreign
              keys for you.
            </p>
            <Button type="button" size="sm" className="mt-3" onClick={onRequestTable}>
              <Plus aria-hidden="true" />
              Add a table
            </Button>
          </div>
        </div>
      ) : null}

      <div className="bg-card/95 absolute bottom-2 left-2 flex items-center gap-0.5 rounded-md border p-0.5 shadow-sm">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6"
          aria-label="Zoom out"
          onClick={() => zoomAround(transform.zoom - 0.15)}
        >
          <Minus aria-hidden="true" />
        </Button>
        <span className="text-muted-foreground w-9 text-center font-mono text-[10px] tabular-nums">
          {Math.round(transform.zoom * 100)}%
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6"
          aria-label="Zoom in"
          onClick={() => zoomAround(transform.zoom + 0.15)}
        >
          <Plus aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-1.5 text-[10px]"
          aria-label="Fit tables in view"
          onClick={fit}
        >
          <Maximize2 aria-hidden="true" />
          Fit
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-1.5 text-[10px]"
          aria-label="Auto-layout tables"
          onClick={() => {
            onAutoLayout();
            setTransform({ x: 24, y: 24, zoom: 1 });
          }}
          disabled={definition.sources.length === 0}
        >
          <LayoutGrid aria-hidden="true" />
          Tidy
        </Button>
      </div>

      {definition.sources.length > 0 ? (
        <div className="text-muted-foreground absolute right-2 bottom-2 hidden rounded-md border bg-card/95 px-2 py-1 font-mono text-[10px] shadow-sm sm:block">
          Drag table headers · wheel zooms · drag the background to pan
        </div>
      ) : null}
    </div>
  );
}
