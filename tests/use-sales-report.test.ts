import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getFunctionName } from "convex/server";
import {
  QueryClient,
  QueryClientProvider,
  notifyManager,
} from "@tanstack/react-query";
import { useSalesReport } from "../components/useSalesReport";

const backend = vi.hoisted(() => ({
  context: undefined as any,
  live: undefined as any,
  queries: [] as any[],
  calculate: vi.fn(),
}));
vi.mock("convex/react", () => ({
  useAction: () => backend.calculate,
}));
vi.mock("convex-helpers/react/cache", () => ({
  useQuery: (reference: any, args: any) => {
    const name = getFunctionName(reference);
    backend.queries.push({ name, args });
    return args === "skip"
      ? undefined
      : name === "analytics:reportContext"
        ? backend.context
        : backend.live;
  },
}));

let root: any, result: any, client: QueryClient;
let mounted = true;
let props: any;
function Report() {
  result = useSalesReport(props);
  return null;
}
async function render() {
  await act(async () => {
    const tree = createElement(
      QueryClientProvider,
      { client },
      mounted ? createElement(Report) : null,
    );
    if (root) root.update(tree);
    else root = create(tree);
  });
}
function deferred() {
  let resolve!: (value: any) => void, reject!: (value: any) => void;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function report(revision = 1, label = "current") {
  return {
    current: { revision, label },
    previous: { revision, label: "previous" },
  };
}
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  notifyManager.setScheduler(queueMicrotask);
  client = new QueryClient();
  mounted = true;
  props = {
    business: { _id: "business", revision: 1, to: "2026-12-07" },
    filters: { from: "2026-12-01", to: "2026-12-07" },
    options: { comparison: "previous", breakdown: "none" },
    view: "summary",
    enabled: true,
  };
  backend.context = {
    revision: 1,
    snapshotReady: true,
    metadata: { freshness: { salesThrough: 1 } },
  };
  backend.live = undefined;
  backend.queries = [];
  backend.calculate.mockReset();
  backend.calculate.mockResolvedValue(report());
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  client.clear();
  notifyManager.setScheduler((callback) => setTimeout(callback, 0));
  vi.restoreAllMocks();
});

test("current reports and comparison calculate automatically without reading sales tables", async () => {
  await render();
  expect(result.dashboard).toEqual(report().current);
  expect(result.previous).toEqual(report().previous);
  expect(result.historical).toBe(false);
  expect(backend.calculate).toHaveBeenCalledTimes(1);
  expect(backend.calculate).toHaveBeenCalledWith(
    expect.objectContaining({ comparison: true }),
  );
  expect(
    backend.queries
      .filter((q) => q.name === "analytics:dashboard")
      .every((q) => q.args === "skip"),
  ).toBe(true);
  await render();
  expect(backend.calculate).toHaveBeenCalledTimes(1);
});

test("out of order action responses cannot replace changed filters", async () => {
  const first = deferred(),
    second = deferred();
  backend.calculate
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  await render();
  props = { ...props, filters: { ...props.filters, warehouse: "North" } };
  await render();
  await act(async () => second.resolve(report(1, "North")));
  await act(async () => first.resolve(report(1, "old")));
  expect(result.dashboard.label).toBe("North");
});

test("new revisions wait for matching context and refresh automatically, including coverage changes", async () => {
  const first = deferred();
  backend.calculate.mockReturnValueOnce(first.promise);
  await render();
  props = { ...props, business: { ...props.business, revision: 2 } };
  await render();
  await act(async () => first.resolve(report(1, "old")));
  expect(result.dashboard).toBeUndefined();
  expect(backend.calculate).toHaveBeenCalledTimes(1);
  backend.calculate.mockResolvedValue(report(2));
  backend.context = { ...backend.context, revision: 2 };
  await render();
  expect(result.dashboard.revision).toBe(2);
  backend.context = {
    ...backend.context,
    metadata: { freshness: { salesThrough: 2 } },
  };
  await render();
  expect(backend.calculate).toHaveBeenCalledTimes(3);
});

test("S3 failure falls back to existing live queries and comparison without retry loops", async () => {
  backend.calculate.mockRejectedValue(new Error("S3 unavailable"));
  backend.live = { revision: 1, invoiceCount: 3 };
  await render();
  expect(result.dashboard).toEqual(backend.live);
  expect(result.previous).toEqual(backend.live);
  expect(
    backend.queries.some(
      (q) => q.name === "analytics:dashboard" && q.args !== "skip",
    ),
  ).toBe(true);
  expect(backend.calculate).toHaveBeenCalledTimes(1);
});

test("legacy data without an archive retains live query behavior", async () => {
  backend.context = { ...backend.context, snapshotReady: false };
  backend.live = { revision: 1, invoiceCount: 3 };
  await render();
  expect(result.dashboard).toEqual(backend.live);
  expect(backend.calculate).not.toHaveBeenCalled();
});

test("historical ranges remain explicit and disabled views do not calculate", async () => {
  props = { ...props, enabled: false };
  await render();
  expect(backend.calculate).not.toHaveBeenCalled();
  props = {
    ...props,
    enabled: true,
    filters: { from: "2026-01-01", to: "2026-12-07" },
  };
  await render();
  expect(result.historical).toBe(true);
  expect(backend.calculate).not.toHaveBeenCalled();
  await act(async () => result.calculate());
  expect(result.dashboard).toEqual(report().current);
  expect(result.calculated).toBe(true);
});

test("disabling a view cancels its pending response", async () => {
  const pending = deferred();
  backend.calculate.mockReturnValueOnce(pending.promise);
  await render();
  props = { ...props, enabled: false };
  await render();
  await act(async () => pending.resolve(report()));
  expect(result.dashboard).toBeUndefined();
});

test("returning to a route renders its cached report without recalculating", async () => {
  await render();
  mounted = false;
  await render();
  mounted = true;
  await render();
  expect(result.dashboard).toEqual(report().current);
  expect(backend.calculate).toHaveBeenCalledTimes(1);
});

test("returning while the report is pending shares the original request", async () => {
  const pending = deferred();
  backend.calculate.mockReturnValueOnce(pending.promise);
  await render();
  mounted = false;
  await render();
  mounted = true;
  await render();
  expect(backend.calculate).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(report()));
  expect(result.dashboard).toEqual(report().current);
});

test("returning to previous filters reuses their report and display-only options do not recalculate", async () => {
  await render();
  const original = props;
  props = { ...props, filters: { ...props.filters, warehouse: "North" } };
  backend.calculate.mockResolvedValue(report(1, "North"));
  await render();
  expect(result.dashboard.label).toBe("North");
  props = { ...original, options: { ...original.options, interval: "month" } };
  await render();
  expect(result.dashboard.label).toBe("current");
  expect(backend.calculate).toHaveBeenCalledTimes(2);
});

test("an import while away from the route invalidates the cached revision", async () => {
  await render();
  mounted = false;
  await render();
  props = { ...props, business: { ...props.business, revision: 2 } };
  backend.context = { ...backend.context, revision: 2 };
  backend.calculate.mockResolvedValue(report(2));
  mounted = true;
  await render();
  expect(result.dashboard.revision).toBe(2);
  expect(backend.calculate).toHaveBeenCalledTimes(2);
});

test("explicit historical calculations survive route changes and refresh only when requested", async () => {
  props = { ...props, filters: { from: "2026-01-01", to: "2026-12-07" } };
  await render();
  expect(backend.calculate).not.toHaveBeenCalled();
  await act(async () => result.calculate());
  mounted = false;
  await render();
  mounted = true;
  await render();
  expect(result.dashboard).toEqual(report().current);
  expect(result.calculated).toBe(true);
  expect(backend.calculate).toHaveBeenCalledTimes(1);
  await act(async () => result.calculate());
  expect(backend.calculate).toHaveBeenCalledTimes(2);
});

test("separate signed-in sessions cannot reuse report results", async () => {
  await render();
  await act(async () => root.unmount());
  root = undefined;
  client.clear();
  client = new QueryClient();
  await render();
  expect(backend.calculate).toHaveBeenCalledTimes(2);
});

test("a failed automatic calculation does not retry on each route visit", async () => {
  backend.calculate.mockRejectedValue(new Error("S3 unavailable"));
  backend.live = { revision: 1, invoiceCount: 3 };
  await render();
  mounted = false;
  await render();
  mounted = true;
  await render();
  expect(result.dashboard).toEqual(backend.live);
  expect(backend.calculate).toHaveBeenCalledTimes(1);
});
