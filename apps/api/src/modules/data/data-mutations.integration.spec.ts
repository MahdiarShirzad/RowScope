import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import type { Pool } from "pg";
import { Pool as PgPool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { ExplorerService } from "../explorer/explorer.service.js";
import { DataMutationsService } from "./data-mutations.service.js";

/**
 * Optional verification against a real PostgreSQL database. Enable it with
 * ROWSCOPE_TEST_DATABASE_URL pointing at a disposable database.
 */
const databaseUrl = process.env.ROWSCOPE_TEST_DATABASE_URL;
const connectionId = "11111111-1111-4111-8111-111111111111";

describe.skipIf(!databaseUrl)("data mutations with real PostgreSQL", () => {
  let pool: Pool;
  let service: DataMutationsService;

  beforeAll(() => {
    pool = new PgPool({ connectionString: databaseUrl });

    service = new DataMutationsService({
      requireTargetPool: async () => pool,
    } as unknown as ExplorerService);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("inserts defaults, generated columns, JSON, arrays, and NULL", async () => {
    const result = await service.insert(connectionId, "rowscope_demo", "public", "accounts", {
      values: {
        email: "First@Example.com",
        nickname: null,
        profile: '{"level": 3}',
        tags: ["alpha", "beta"],
      },
    });

    expect(result.row.values).toMatchObject({
      email: "First@Example.com",
      email_lower: "first@example.com",
      balance: "0.0000000000",
      nickname: null,
      active: true,
      profile: '{"level": 3}',
      tags: ["alpha", "beta"],
    });
    expect(typeof result.row.values.id).toBe("string");
    expect(typeof result.row.values.created_at).toBe("string");
    expect(result.row.version).toMatch(/^\d+$/);
    expect(result.editing.insertColumns).not.toContain("id");
    expect(result.editing.insertColumns).not.toContain("email_lower");

    await service.delete(connectionId, "rowscope_demo", "public", "accounts", {
      primaryKey: { id: String(result.row.values.id) },
      expectedVersion: result.row.version!,
    });
  });

  it("returns a unique constraint failure without driver text", async () => {
    const first = await service.insert(connectionId, "rowscope_demo", "public", "accounts", {
      values: { email: "duplicate@example.com" },
    });

    await expect(
      service.insert(connectionId, "rowscope_demo", "public", "accounts", {
        values: { email: "duplicate@example.com" },
      }),
    ).rejects.toThrow(/A record with the same unique value already exists/);

    await service.delete(connectionId, "rowscope_demo", "public", "accounts", {
      primaryKey: { id: String(first.row.values.id) },
      expectedVersion: first.row.version!,
    });
  });

  it("updates only sent columns, detects stale versions, and deletes once", async () => {
    const inserted = await service.insert(connectionId, "rowscope_demo", "public", "accounts", {
      values: { email: "lifecycle@example.com", nickname: "Before" },
    });
    const id = String(inserted.row.values.id);
    const version = inserted.row.version!;

    const updated = await service.update(connectionId, "rowscope_demo", "public", "accounts", {
      primaryKey: { id },
      changes: { nickname: null, balance: "12345678901234567890.1234" },
      expectedVersion: version,
    });

    expect(updated.row.values).toMatchObject({
      id,
      email: "lifecycle@example.com",
      nickname: null,
      balance: "12345678901234567890.1234000000",
      tags: [],
      active: true,
    });
    expect(updated.row.version).not.toBe(version);

    await expect(
      service.update(connectionId, "rowscope_demo", "public", "accounts", {
        primaryKey: { id },
        changes: { nickname: "Stale" },
        expectedVersion: version,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    await expect(
      service.delete(connectionId, "rowscope_demo", "public", "accounts", {
        primaryKey: { id },
        expectedVersion: version,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    await expect(
      service.delete(connectionId, "rowscope_demo", "public", "accounts", {
        primaryKey: { id },
        expectedVersion: updated.row.version!,
      }),
    ).resolves.toEqual({ deleted: true });

    await expect(
      service.delete(connectionId, "rowscope_demo", "public", "accounts", {
        primaryKey: { id },
        expectedVersion: updated.row.version!,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("supports composite primary keys and check constraints", async () => {
    const inserted = await service.insert(connectionId, "rowscope_demo", "public", "order_items", {
      values: { order_id: "10", line_no: "1", qty: "2", note: null },
    });

    expect(inserted.row.values).toMatchObject({
      order_id: 10,
      line_no: 1,
      qty: 2,
      note: null,
    });

    const updated = await service.update(connectionId, "rowscope_demo", "public", "order_items", {
      primaryKey: { order_id: "10", line_no: "1" },
      changes: { qty: "5" },
      expectedVersion: inserted.row.version!,
    });

    expect(updated.row.values.qty).toBe(5);

    await expect(
      service.insert(connectionId, "rowscope_demo", "public", "order_items", {
        values: { order_id: "10", line_no: "2", qty: "0" },
      }),
    ).rejects.toThrow(/check constraint/);

    await expect(
      service.delete(connectionId, "rowscope_demo", "public", "order_items", {
        primaryKey: { order_id: "10", line_no: "1" },
        expectedVersion: updated.row.version!,
      }),
    ).resolves.toEqual({ deleted: true });
  });

  it("preserves bigint and numeric precision and date/time text", async () => {
    const inserted = await service.insert(connectionId, "rowscope_demo", "public", "measurements", {
      values: {
        id: "9007199254740993",
        amount: "12345678901234567890.1234567890",
        tags: ["a", "b"],
        payload: '{"big": 9007199254740993}',
        taken_on: "2026-01-02",
        taken_at: "2026-01-02 03:04:05",
      },
    });

    expect(inserted.row.values).toMatchObject({
      id: "9007199254740993",
      amount: "12345678901234567890.1234567890",
      tags: ["a", "b"],
      payload: '{"big": 9007199254740993}',
      taken_on: "2026-01-02",
      taken_at: "2026-01-02 03:04:05",
    });

    await service.delete(connectionId, "rowscope_demo", "public", "measurements", {
      primaryKey: { id: "9007199254740993" },
      expectedVersion: inserted.row.version!,
    });
  });

  it("maps foreign-key and not-null failures", async () => {
    await pool.query("INSERT INTO parents (id, label) VALUES (1, 'parent') ON CONFLICT DO NOTHING");

    await expect(
      service.insert(connectionId, "rowscope_demo", "public", "children", {
        values: { id: "1", parent_id: "999", note: "missing parent" },
      }),
    ).rejects.toThrow(/foreign-key/);

    await expect(
      service.insert(connectionId, "rowscope_demo", "public", "children", {
        values: { id: "2" },
      }),
    ).rejects.toThrow(/cannot be NULL/);
  });

  it("rejects read-only relations, generated columns, and unsafe payloads", async () => {
    await expect(
      service.insert(connectionId, "rowscope_demo", "public", "account_emails", {
        values: { email: "view@example.com" },
      }),
    ).rejects.toThrow(/read-only/);

    await expect(
      service.insert(connectionId, "rowscope_demo", "public", "no_key", {
        values: { value: "x" },
      }),
    ).rejects.toThrow(/no primary key/);

    await expect(
      service.insert(connectionId, "rowscope_demo", "public", "accounts", {
        values: { email: "generated@example.com", email_lower: "manual" },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.insert(connectionId, "rowscope_demo", "public", "accounts", {
        values: { email: "json@example.com", profile: "{bad" },
      }),
    ).rejects.toThrow(/not valid/);

    await expect(
      service.insert(connectionId, "rowscope_demo", "public", "accounts", {
        values: { 'email"; DROP TABLE accounts; --': "x" },
      }),
    ).rejects.toThrow(/cannot be written/);

    const stillThere = await pool.query("SELECT to_regclass('public.accounts') AS name");

    expect(stillThere.rows[0]?.name).toBe("accounts");
  });
});
