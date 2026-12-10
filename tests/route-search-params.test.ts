import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  replaceRouteQuery,
  useRouteSearchParams,
} from "../components/useRouteSearchParams";

const navigation = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(navigation.query),
}));

let root: any;
let value: URLSearchParams;
let browser: any;

function Query() {
  value = useRouteSearchParams();
  return createElement("input", { value: value.get("search") ?? "" });
}

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  navigation.query = "";
  browser = Object.assign(new EventTarget(), {
    location: { search: "" },
    history: {
      replaceState: vi.fn((_state, _title, href) => {
        browser.location.search = new URL(href, "https://example.com").search;
      }),
    },
  });
  vi.stubGlobal("window", browser);
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  vi.unstubAllGlobals();
});

test("typing reads the latest URL even while Next search params lag behind", async () => {
  await act(async () => {
    root = create(createElement(Query));
  });
  let typed = "";
  for (const letter of "Arepa Patrona") {
    typed += letter;
    await act(async () =>
      replaceRouteQuery(
        `/local/products?${new URLSearchParams({ search: typed })}`,
      ),
    );
    expect(root.root.findByType("input").props.value).toBe(typed);
  }
  navigation.query = "search=Arepa";
  await act(async () => root.update(createElement(Query)));
  expect(value.get("search")).toBe("Arepa Patrona");
});

test("browser history and Next navigation restore URL state without rewriting history", async () => {
  await act(async () => {
    root = create(createElement(Query));
  });
  await act(async () => {
    browser.location.search = "?search=previous";
    browser.dispatchEvent(new Event("popstate"));
  });
  expect(value.get("search")).toBe("previous");
  browser.location.search = "?search=next";
  navigation.query = "search=next";
  await act(async () => root.update(createElement(Query)));
  expect(value.get("search")).toBe("next");
  expect(browser.history.replaceState).not.toHaveBeenCalled();
});
