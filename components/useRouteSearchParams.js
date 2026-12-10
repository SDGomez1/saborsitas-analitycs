"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";

const queryChange = "workspace-query-change";
const snapshot = () => window.location.search;

function subscribe(listener) {
  window.addEventListener("popstate", listener);
  window.addEventListener(queryChange, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(queryChange, listener);
  };
}

export function replaceRouteQuery(href) {
  window.history.replaceState(null, "", href);
  window.dispatchEvent(new Event(queryChange));
}

export function useRouteSearchParams() {
  const params = useSearchParams();
  useEffect(() => {
    window.dispatchEvent(new Event(queryChange));
  }, [params]);
  const query = useSyncExternalStore(subscribe, snapshot, () => {
    const value = params.toString();
    return value ? `?${value}` : "";
  });
  return useMemo(() => new URLSearchParams(query), [query]);
}
