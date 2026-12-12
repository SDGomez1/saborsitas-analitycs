import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BaselineDraftProvider } from "../components/BaselineDraft.jsx";
import InventoryBaselines from "../components/InventoryBaselines.jsx";

const backend = vi.hoisted(() => ({
  save: vi.fn(),
  data: {
    warehouse: "Local",
    catalog: [
      { code: "A", name: "Diva" },
      { code: "B", name: "Tóxica" },
      { code: "C", name: "Soltera" },
    ],
    counts: [
      { day: "2026-01-01", code: "A", quantity: 4 },
      { day: "2026-01-02", code: "A", quantity: 6 },
    ],
  },
}));
vi.mock("convex-helpers/react/cache", () => ({ useQuery: () => backend.data }));
vi.mock("convex/react", () => ({
  useMutation: () => backend.save,
}));

let root: any;
const onSaved = vi.fn();
const confirm = vi.fn();
const screen = () =>
  createElement(
    BaselineDraftProvider,
    null,
    createElement(InventoryBaselines, { businessId: "shop", onSaved }),
  );
const find = (props: object) => root.root.findByProps(props);
const click = (label: string) =>
  act(async () => {
    root.root
      .findAllByType("button")
      .find((button: any) => button.children.includes(label))
      .props.onClick();
  });
const change = (props: object, value: string) =>
  act(async () => find(props).props.onChange({ target: { value } }));
const submit = () =>
  act(async () =>
    root.root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  confirm.mockReturnValue(true);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { confirm }));
  await act(async () => {
    root = create(screen());
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

test("selects the latest count and edits an earlier date without changing other rows", async () => {
  expect(find({ id: "baseline-day" }).props.value).toBe("2026-01-02");
  await change({ id: "baseline-day" }, "2026-01-01");
  await click("Editar inventario");
  const units = { "aria-label": "Unidades de Diva A" };
  expect(find(units).props.value).toBe("4");
  await change(units, "2,5");
  await change({ id: "baseline-search" }, "toxica");
  await change({ "aria-label": "Unidades de Tóxica B" }, "0");
  await submit();
  expect(backend.save).not.toHaveBeenCalled();
  await click("Confirmar y guardar");
  expect(backend.save).toHaveBeenCalledWith({
    businessId: "shop",
    day: "2026-01-01",
    create: false,
    changes: [
      { code: "A", previous: 4, quantity: 2.5 },
      { code: "B", previous: null, quantity: 0 },
    ],
  });
  expect(onSaved).toHaveBeenCalledOnce();
});

test("new inventories reject duplicate dates and invalid quantities, and can be cancelled", async () => {
  await click("Nuevo inventario base");
  await change({ id: "baseline-day" }, "2026-01-02");
  expect(find({ type: "submit" }).props.disabled).toBe(true);
  await change({ id: "baseline-day" }, "2026-01-03");
  const units = { "aria-label": "Unidades de Diva A" };
  await change(units, "-2");
  await submit();
  expect(backend.save).not.toHaveBeenCalled();
  confirm.mockReturnValueOnce(false);
  await click("Cancelar");
  expect(find(units).props.value).toBe("-2");
  await click("Cancelar");
  expect(root.root.findAllByProps(units)).toHaveLength(0);
  await click("Nuevo inventario base");
  expect(find(units).props.value).toBe("");
  await change({ id: "baseline-day" }, "2026-01-03");
  await change(units, "5");
  await submit();
  expect(backend.save).not.toHaveBeenCalled();
  await click("Confirmar y guardar");
  expect(backend.save).toHaveBeenCalledWith({
    businessId: "shop",
    day: "2026-01-03",
    create: true,
    changes: [{ code: "A", previous: null, quantity: 5 }],
  });
});

test("a newer count invalidates a review and a failed save preserves the draft", async () => {
  await click("Editar inventario");
  const units = { "aria-label": "Unidades de Diva A" };
  await change(units, "8");
  await submit();
  const current = backend.data.counts[1];
  try {
    current.quantity = 7;
    await act(async () => root.update(screen()));
    const button = root.root
      .findAllByType("button")
      .find((node: any) => node.children.includes("Confirmar y guardar"));
    expect(button.props.disabled).toBe(true);
    await click("Volver a editar");
    expect(find(units).props.value).toBe("8");
    await submit();
    backend.save.mockRejectedValueOnce({ data: "No se guardó" });
    await click("Confirmar y guardar");
    expect(backend.save.mock.calls[0][0].changes).toEqual([
      { code: "A", previous: 7, quantity: 8 },
    ]);
    expect(onSaved).not.toHaveBeenCalled();
    await click("Volver a editar");
    expect(find(units).props.value).toBe("8");
  } finally {
    current.quantity = 6;
  }
});

test("draft survives navigation and unloading only warns during editing", async () => {
  await click("Editar inventario");
  const units = { "aria-label": "Unidades de Diva A" };
  await change(units, "12");
  await act(async () => root.update(createElement(BaselineDraftProvider)));
  const unload = () =>
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  expect(unload()).toBe(false);
  await act(async () => root.update(screen()));
  expect(find(units).props.value).toBe("12");
  await click("Cancelar");
  expect(unload()).toBe(true);
});
