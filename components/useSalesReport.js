import { useState } from "react";
import { useAction, useQuery } from "convex/react";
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
  const key = JSON.stringify([args, options, view, historicalRange]);
  const [request, setRequest] = useState({ key });
  const historical = historicalRange || Boolean(request.overflow);
  const current = useQuery(
    api.analytics.dashboard,
    enabled && !historical ? liveArgs : "skip",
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
  const calculateReport = useAction(api.historicalAnalytics.calculate);
  if (request.key !== key) setRequest({ key });
  else if (!historical && current?.errorCode === "HISTORICAL_REQUIRED")
    setRequest({ key, overflow: "current" });
  else if (!historical && previous?.errorCode === "HISTORICAL_REQUIRED")
    setRequest({ key, overflow: "previous", fallbackCurrent: current });
  const stale =
    request.revision !== undefined &&
    (request.revision !== business.revision ||
      (request.result &&
        request.result.current.revision !== business.revision));

  async function calculate() {
    const pending = {
      ...request,
      revision: business.revision,
      loading: true,
      error: undefined,
      result: undefined,
    };
    setRequest(pending);
    try {
      const result = await calculateReport({ ...args, comparison: compare });
      setRequest((active) =>
        active === pending ? { ...pending, loading: false, result } : active,
      );
    } catch (error) {
      const message =
        typeof error?.data === "string"
          ? error.data
          : "No se pudo calcular el reporte. Inténtalo de nuevo.";
      setRequest((active) =>
        active === pending
          ? { ...pending, loading: false, error: message }
          : active,
      );
    }
  }

  const result = !stale && request.key === key ? request.result : undefined;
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
    calculated: Boolean(result),
    comparisonOverflow,
    historical,
    calculate,
    loading: !stale && request.loading,
    error: !stale && request.error,
    stale,
  };
}
