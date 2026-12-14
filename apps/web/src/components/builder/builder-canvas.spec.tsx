import type {
  ForeignKeyInfo,
  RelationColumn,
  RelationStructure,
  VisualQueryDefinition,
} from "@rowscope/shared-types";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { addJoin, addSource, createDefinition } from "@/lib/builder";

import { BuilderCanvas } from "./builder-canvas";

const customersId = "11111111-1111-4111-8111-111111111111";
const ordersId = "22222222-2222-4222-8222-222222222222";

function column(name: string, dataType = "text", primaryKey = false): RelationColumn {
  return {
    name,
    ordinalPosition: 1,
    dataType,
    underlyingType: dataType,
    typeName: dataType,
    typeSchema: "pg_catalog",
    typeKind: "base",
    isArray: false,
    nullable: !primaryKey,
    defaultValue: null,
    isIdentity: false,
    identityGeneration: null,
    isGenerated: false,
    generatedKind: null,
    isPrimaryKey: primaryKey,
  };
}

const foreignKey: ForeignKeyInfo = {
  name: "fk_orders_customer",
  sourceSchema: "public",
  sourceRelation: "orders",
  sourceColumns: ["customer_id"],
  referencedSchema: "public",
  referencedRelation: "customers",
  referencedColumns: ["id"],
  onUpdate: "no_action",
  onDelete: "no_action",
  matchType: "simple",
  deferrable: false,
  initiallyDeferred: false,
  definition: "FOREIGN KEY (customer_id) REFERENCES customers (id)",
};

function structure(name: string, columns: RelationColumn[], foreignKeys: ForeignKeyInfo[] = []) {
  return {
    schema: "public",
    name,
    kind: "table" as const,
    owner: "postgres",
    estimatedRows: 5,
    totalSizeBytes: 8192,
    comment: null,
    viewDefinition: null,
    columns,
    primaryKey: { name: `${name}_pkey`, columns: ["id"] },
    foreignKeys,
    indexes: [],
    constraints: [],
  } satisfies RelationStructure;
}

const customers = structure("customers", [column("id", "integer", true), column("name")]);
const orders = structure(
  "orders",
  [column("id", "integer", true), column("customer_id", "integer"), column("total", "numeric")],
  [foreignKey],
);

function definition(): VisualQueryDefinition {
  let query = createDefinition();

  query = addSource(
    query,
    {
      id: customersId,
      schema: "public",
      relation: "customers",
      alias: "c",
      position: { x: 0, y: 0 },
    },
    customers.columns,
  );
  query = addSource(
    query,
    {
      id: ordersId,
      schema: "public",
      relation: "orders",
      alias: null,
      position: { x: 340, y: 0 },
    },
    orders.columns,
  );

  return query;
}

function renderCanvas(
  query: VisualQueryDefinition = definition(),
  handlers: Partial<Parameters<typeof BuilderCanvas>[0]> = {},
) {
  const props = {
    definition: query,
    structures: { [customersId]: customers, [ordersId]: orders },
    selectedSourceId: null,
    onSelectSource: vi.fn(),
    onMoveSource: vi.fn(),
    onRemoveSource: vi.fn(),
    onToggleColumn: vi.fn(),
    onRequestTable: vi.fn(),
    onAutoLayout: vi.fn(),
    ...handlers,
  };

  return { ...render(<BuilderCanvas {...props} />), props };
}

describe("BuilderCanvas", () => {
  it("shows table names, columns, types, keys, and relationships", () => {
    const { container } = renderCanvas();

    expect(screen.getByRole("group", { name: "Table public.customers" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Table public.orders" })).toBeTruthy();
    expect(screen.getByText("customer_id")).toBeTruthy();
    expect(screen.getByText("numeric")).toBeTruthy();
    expect(container.querySelectorAll('[aria-label="Primary key"]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('[aria-label="Foreign key"]').length).toBeGreaterThan(0);
    expect(screen.getByText("FK")).toBeTruthy();
    expect(screen.getByText("3 columns")).toBeTruthy();
  });

  it("renders join edges with their type and skips duplicate FK lines", () => {
    const query = addJoin(definition(), {
      id: "33333333-3333-4333-8333-333333333333",
      type: "left",
      leftSourceId: customersId,
      rightSourceId: ordersId,
      conditions: [
        {
          id: "44444444-4444-4444-8444-444444444444",
          left: { sourceId: customersId, column: "id" },
          right: { sourceId: ordersId, column: "customer_id" },
          operator: "eq",
        },
      ],
    });

    renderCanvas(query);

    expect(screen.getByText("LEFT")).toBeTruthy();
    expect(screen.queryByText("FK")).toBeNull();
  });

  it("toggles a column and removes a table", () => {
    const { props } = renderCanvas();

    fireEvent.click(screen.getByRole("button", { name: "Deselect customers.id" }));

    expect(props.onToggleColumn).toHaveBeenCalledWith({ sourceId: customersId, column: "id" });

    fireEvent.click(screen.getByRole("button", { name: "Remove table public.orders" }));

    expect(props.onRemoveSource).toHaveBeenCalledWith(ordersId);
  });

  it("drags a table by its header", () => {
    const { props } = renderCanvas();

    fireEvent.pointerDown(screen.getByTestId(`builder-node-header-${customersId}`), {
      button: 0,
      clientX: 10,
      clientY: 20,
    });
    fireEvent.pointerMove(window, { clientX: 110, clientY: 70 });
    fireEvent.pointerUp(window);

    expect(props.onSelectSource).toHaveBeenCalledWith(customersId);
    expect(props.onMoveSource).toHaveBeenCalledWith(customersId, { x: 100, y: 50 });
  });

  it("zooms and runs auto-layout", () => {
    const { props } = renderCanvas();

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("115%")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Auto-layout tables" }));
    expect(props.onAutoLayout).toHaveBeenCalled();
    expect(screen.getByText("100%")).toBeTruthy();
  });

  it("shows a clear empty state", () => {
    const onRequestTable = vi.fn();

    renderCanvas(createDefinition(), { onRequestTable });

    expect(screen.getByText("Start with a table")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add a table" }));
    expect(onRequestTable).toHaveBeenCalled();
  });

  it("shows a loading node while metadata arrives", () => {
    renderCanvas(definition(), { structures: { [customersId]: customers } });

    expect(screen.getByText("Loading columns…")).toBeTruthy();
  });
});
