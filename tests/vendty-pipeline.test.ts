import { readFile } from "node:fs/promises";
import { expect, test, vi } from "vitest";
import ExcelJS from "exceljs";
import { createAuthBackend } from "./auth-helpers";
import { internal } from "../convex/_generated/api";
import { parseWorkbook } from "../lib/pipeline.mjs";

const storage = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("../convex/workflows", () => ({
  workflow: { start: async () => "test-workflow" },
}));
vi.mock("../convex/aws", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../convex/aws")>()),
  readObject: async (key: string) => Buffer.from(storage.get(key)!),
  putObject: async (key: string, data: Uint8Array) => {
    storage.set(key, Buffer.from(data));
    return { versionId: "test-version" };
  },
}));

async function reserved(bytes: Buffer, from: string, to: string) {
  const t = createAuthBackend();
  const { businessId, runId } = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert("users", {
      email: "owner@example.test",
    });
    const businessId = await ctx.db.insert("businesses", {
      ownerId,
      name: "Test",
      timezone: "America/Bogota",
      revision: 0,
    });
    const connectionId = await ctx.db.insert("vendtyConnections", {
      businessId,
      email: "owner@example.test",
      encryptedCredentials: "secret",
      enabled: false,
      hourLocal: 6,
      lookbackDays: 3,
      nextRunAt: Date.now(),
      revision: 1,
      coverageStart: from,
    });
    const runId = await ctx.db.insert("vendtyRuns", {
      businessId,
      connectionId,
      configRevision: 1,
      from,
      to,
      status: "running",
      phase: "waiting",
      lease: "worker",
      leaseUntil: Date.now() + 120000,
      createdAt: Date.now(),
      coverageStatus: "pending",
      jobUuid: "83cec5d2-7e41-49a6-8843-8a0075275496",
    });
    return { businessId, runId };
  });
  const objectKey = `raw/${businessId}/file.xlsx`;
  storage.set(objectKey, bytes);
  const importId = await t.mutation(internal.imports.reserve, {
    businessId,
    filename: "transactions.xlsx",
    size: bytes.length,
    objectKey,
    source: "vendty",
    vendtyRunId: runId,
    lease: "worker",
  });
  await t.mutation(internal.imports.received, {
    importId,
    objectKey,
    vendtyRunId: runId,
    lease: "worker",
  });
  await t.mutation(internal.imports.dispatch, { businessId });
  return { t, businessId, runId, importId };
}

test("a valid zero-sales Vendty report confirms declared days without weakening manual validation", async () => {
  const bytes = await readFile(
    new URL("../data/transacciones-source.xlsx", import.meta.url),
  );
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as any);
  const sheet = workbook.getWorksheet("Transacciones")!;
  let footer: any;
  sheet.eachRow((row) => {
    if (row.getCell("V").value === "Devoluciones:") footer = row.values;
  });
  expect(footer).toBeDefined();
  const zeroWorkbook = new ExcelJS.Workbook();
  const zeroSheet = zeroWorkbook.addWorksheet("Transacciones");
  zeroSheet.addRow(sheet.getRow(1).values);
  const row = zeroSheet.addRow(footer);
  for (const col of ["Y", "W", "AA", "AC"]) row.getCell(col).value = "0";
  const empty = Buffer.from(await zeroWorkbook.xlsx.writeBuffer());
  await expect(parseWorkbook(empty, "transactions.xlsx")).rejects.toThrow(
    "vacío",
  );
  expect(
    (await parseWorkbook(empty, "transactions.xlsx", { allowEmpty: true }))
      .invoices,
  ).toEqual([]);
  const { t, businessId, importId } = await reserved(
    empty,
    "2026-11-29",
    "2026-11-30",
  );
  await t.action(internal.processor.prepare, { importId });
  await t.action(internal.processor.stage, { importId });
  await t.mutation(internal.imports.publish, { importId });
  expect(
    (
      await t.run((ctx) =>
        ctx.db
          .query("vendtyCoverage")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .unique(),
      )
    )?.ranges,
  ).toEqual([{ from: "2026-11-29", to: "2026-11-30" }]);
  row.getCell("AC").value = "10";
  await expect(
    parseWorkbook(
      Buffer.from(await zeroWorkbook.xlsx.writeBuffer()),
      "transactions.xlsx",
      { allowEmpty: true },
    ),
  ).rejects.toThrow("vacío");
});

test("out-of-range invoices cannot mark requested dates as covered", async () => {
  const bytes = await readFile(
    new URL("../data/transacciones-source.xlsx", import.meta.url),
  );
  const { t, businessId, importId } = await reserved(
    bytes,
    "2026-12-01",
    "2026-12-03",
  );
  await expect(
    t.action(internal.processor.prepare, { importId }),
  ).rejects.toThrow("fuera del período");
  expect(
    await t.run((ctx) =>
      ctx.db
        .query("vendtyCoverage")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .unique(),
    ),
  ).toBeNull();
  expect((await t.run((ctx) => ctx.db.get(businessId)))?.revision).toBe(0);
});
