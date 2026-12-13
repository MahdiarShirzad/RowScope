import type { RelationSummary } from "@rowscope/shared-types";
import { describe, expect, it } from "vitest";

import {
  breadcrumbs,
  explorerKeys,
  formatBytes,
  formatEstimatedRows,
  groupRelations,
  relationKindLabel,
} from "./explorer";

function relation(name: string, kind: RelationSummary["kind"]): RelationSummary {
  return {
    schema: "app",
    name,
    kind,
    owner: "postgres",
    estimatedRows: 1,
    totalSizeBytes: 1024,
  };
}

describe("explorer helpers", () => {
  it("scopes every query key by connection and target", () => {
    const first = explorerKeys.databases("connection-a", false);
    const second = explorerKeys.databases("connection-b", false);

    expect(first).not.toEqual(second);
    expect(first[0]).toBe("explorer");
    expect(explorerKeys.schemas("connection-a", "app", false)).toContain("app");
    expect(explorerKeys.relations("connection-a", "app", "public")).toEqual([
      "explorer",
      "connection-a",
      "relations",
      "app",
      "public",
    ]);
    expect(explorerKeys.structure("connection-a", "app", "public", "orders")).toEqual([
      "explorer",
      "connection-a",
      "structure",
      "app",
      "public",
      "orders",
    ]);
  });

  it("groups relations by kind and omits empty groups", () => {
    const groups = groupRelations([
      relation("orders", "table"),
      relation("events", "partitioned_table"),
      relation("active_orders", "view"),
      relation("totals", "materialized_view"),
      relation("remote", "foreign_table"),
    ]);

    expect(groups.map((group) => group.label)).toEqual([
      "Tables",
      "Views",
      "Materialized views",
      "Other relations",
    ]);
    expect(groups[0]?.relations.map((entry) => entry.name)).toEqual(["orders", "events"]);
    expect(groupRelations([])).toEqual([]);
  });

  it("formats byte sizes and marks estimates", () => {
    expect(formatBytes(null)).toBe("Unknown");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatEstimatedRows(null)).toBe("No estimate");
    expect(formatEstimatedRows(12_345)).toBe("~12,345");
  });

  it("labels every relation kind", () => {
    expect(relationKindLabel("table")).toBe("Table");
    expect(relationKindLabel("partitioned_table")).toBe("Partitioned table");
    expect(relationKindLabel("materialized_view")).toBe("Materialized view");
    expect(relationKindLabel("foreign_table")).toBe("Foreign table");
  });

  it("builds breadcrumbs for partial and full selections", () => {
    expect(breadcrumbs("Local", { database: null, schema: null, relation: null })).toEqual([
      { label: "Local", kind: "connection" },
    ]);
    expect(breadcrumbs("Local", { database: "app", schema: "public", relation: "orders" })).toEqual(
      [
        { label: "Local", kind: "connection" },
        { label: "app", kind: "database" },
        { label: "public", kind: "schema" },
        { label: "orders", kind: "relation" },
      ],
    );
  });
});
