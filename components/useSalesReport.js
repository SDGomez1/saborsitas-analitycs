import { useState } from "react";
import { useAction } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { useQuery as useCachedReport } from "@tanstack/react-query";
import { api } from "../convex/_generated/api";
import { previousPeriod } from "../lib/period-comparison.mjs";
import { needsHistoricalReport } from "../lib/sales-report-range.mjs";

export function useSalesReport({ business, filters, options, view, enabled }) {
  const compare = view === "summary" && options.comparison === "previous";
  const historicalRange =
    enabled && needsHistoricalReport(filters, business.to, compare);
  const args = {
    businessId: business._id,
    ...filters,
    ...(view === "products" ? { includeProductHours: true } : {}),
    ...(view === "summary" && options.breakdown !== "none"
      ? { breakdown: options.breakdown }
      : {}),
  };
  const liveArgs = {
    ...args,
    ...(view === "summary" ? { includeCoverage: true } : {}),
  };
  const key = JSON.stringify([args, compare, historicalRange]);
  const [request, setRequest] = useState({ key });
  const historical =
    historicalRange || (request.key === key && Boolean(request.overflow));
  const context = useQuery(
    api.analytics.reportContext,
    enabled ? { businessId: business._id } : "skip",
  );
  const calculateReport = useAction(api.historicalAnalytics.calculate);
  const automatic = enabled && !historical && context?.snapshotReady;
  const contextReady = context?.revision === business.revision;
  const report = useCachedReport({
    queryKey: ["sales-report", args, compare, business.revision, context],
    queryFn: () => calculateReport({ ...args, comparison: compare }),
    enabled: Boolean(automatic && contextReady),
    staleTime: Infinity,
    gcTime: 3_600_000,
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const current = useQuery(
    api.analytics.dashboard,
    enabled && !historical && context && (!automatic || report.isError)
      ? liveArgs
      : "skip",
  );
  const period =
    compare &&
    enabled &&
    !historical &&
    current &&
    !current.error &&
    !current.errorCode
      ? previousPeriod(filters.from, filters.to)
      : null;
  const previous = useQuery(
    api.analytics.dashboard,
    period ? { ...liveArgs, from: period.from, to: period.to } : "skip",
  );
  if (request.key !== key) setRequest({ key });
  else if (!historical && current?.errorCode === "HISTORICAL_REQUIRED")
    setRequest({ key, overflow: "current" });
  else if (!historical && previous?.errorCode === "HISTORICAL_REQUIRED")
    setRequest({ key, overflow: "previous", fallbackCurrent: current });
  const result =
    enabled &&
    contextReady &&
    report.data?.current.revision === business.revision
      ? report.data
      : undefined;
  const stale =
    historical &&
    request.revision !== undefined &&
    request.revision !== business.revision;
  const comparisonOverflow = request.overflow === "previous";
  const fallback = request.fallbackCurrent;
  return {
    dashboard:
      result?.current ??
      current ??
      (fallback?.revision === business.revision ? fallback : undefined),
    previous:
      result?.previous ??
      (comparisonOverflow
        ? {
            error: "Calcula el reporte histórico para comparar ambos períodos.",
          }
        : previous),
    calculated: Boolean(historical && result),
    comparisonOverflow,
    historical,
    calculate: async () => {
      if (!enabled || !contextReady) return;
      setRequest((active) => ({ ...active, revision: business.revision }));
      await report.refetch();
    },
    loading: historical && report.isFetching,
    error:
      historical && report.isError
        ? typeof report.error?.data === "string"
          ? report.error.data
          : "No se pudo calcular el reporte. Inténtalo de nuevo."
        : undefined,
    stale,
  };
}
