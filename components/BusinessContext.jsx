"use client";

import { createContext, useContext, useRef, useState } from "react";
import { ConvexQueryCacheProvider } from "convex-helpers/react/cache";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BaselineDraftProvider } from "./BaselineDraft.jsx";

const BusinessContext = createContext(null);
const ForecastContext = createContext(null);

export function BusinessProvider({ business, settings, children }) {
  const [reports] = useState(() => new QueryClient());
  const [days, setDays] = useState("");
  const [request, setRequest] = useState({});
  const [copyState, setCopyState] = useState({});
  const pending = useRef(false);
  return (
    <BusinessContext.Provider value={{ business, settings }}>
      <ForecastContext.Provider
        value={{
          days,
          setDays,
          request,
          setRequest,
          copyState,
          setCopyState,
          pending,
        }}
      >
        <ConvexQueryCacheProvider expiration={3_600_000} maxIdleEntries={100}>
          <QueryClientProvider client={reports}>
            <BaselineDraftProvider>{children}</BaselineDraftProvider>
          </QueryClientProvider>
        </ConvexQueryCacheProvider>
      </ForecastContext.Provider>
    </BusinessContext.Provider>
  );
}

export const useBusiness = () => useContext(BusinessContext);
export const useForecastState = () => useContext(ForecastContext);
