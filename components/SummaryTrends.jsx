"use client";

import { useId, useState } from "react";
import { useQuery } from "convex/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from "recharts";
import { Info, TrendingDown, TrendingUp, Minus } from "lucide-react";
import { api } from "../convex/_generated/api";
import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { ChartContainer, ChartTooltip } from "./ui/chart";
import {
  comparisonReady,
  dailySeries,
  metricValue,
  previousPeriod,
  relativeChange,
} from "../lib/period-comparison.mjs";
import {
  formatMoney,
  formatNumber,
  formatQuantity,
  formatPercent,
  formatDay,
} from "../lib/analytics-display.mjs";

const metrics = [
  {
    key: "net",
    label: "Ventas netas",
    note: "Ventas sin impuestos, con descuentos ya aplicados.",
    type: "money",
  },
  {
    key: "count",
    label: "Facturas",
    note: "Cada factura cuenta una vez. No equivale a clientes únicos.",
    type: "count",
  },
  {
    key: "average",
    label: "Ticket promedio",
    note: "Promedio por factura, con impuestos y sin propinas.",
    type: "money",
  },
  {
    key: "profit",
    label: "Aporte bruto",
    note: "Ventas netas menos costo de productos. No es la ganancia final.",
    type: "money",
  },
  {
    key: "quantity",
    label: "Unidades",
    note: "Unidades informadas en Vendty. No se descuentan devoluciones otra vez.",
    type: "quantity",
  },
];
const chartConfig = {
  current: { label: "Período actual", color: "var(--chart-current)" },
  previous: { label: "Período anterior", color: "var(--chart-previous)" },
  partial: { label: "Hoy · parcial", color: "var(--chart-current)" },
};
const shortDay = (value) =>
  new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
const numeric = (value, metric) =>
  value === null
    ? null
    : Number(value) / (metric.type === "count" ? 1 : 1000000);
const formatted = (value, metric) =>
  value === null
    ? "Sin datos"
    : metric.type === "money"
      ? formatMoney(value)
      : metric.type === "quantity"
        ? formatQuantity(Number(value) / 1000000)
        : formatNumber(Number(value));
const compact = (value, metric) =>
  `${metric.type === "money" ? "$ " : ""}${new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 }).format(value)}`;

function TrendTooltip({ active, payload, metric, compare, hourly = false }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="summary-tooltip">
      <strong>
        {hourly ? `${row.day}:00–${row.day}:59` : formatDay(row.day)}
        {row.partialDay ? " · Parcial" : ""}
      </strong>
      <div>
        <span>
          <i />
          {hourly ? "Actual" : "Este período"}
        </span>
        <b>{formatted(row.exactCurrent, metric)}</b>
      </div>
      {compare && (
        <div>
          <span>
            <i className="previous" />
            {hourly ? "Anterior" : formatDay(row.previousDay)}
          </span>
          <b>{formatted(row.exactPrevious, metric)}</b>
        </div>
      )}
    </div>
  );
}

function isolatedDot(rows, key) {
  return ({ cx, cy, index, stroke }) =>
    rows[index]?.[key] != null &&
    (rows.length < 3 ||
      (rows[index - 1]?.[key] == null && rows[index + 1]?.[key] == null)) ? (
      <circle key={index} cx={cx} cy={cy} r={3} fill={stroke} stroke="none" />
    ) : null;
}

function MetricCard({
  metric,
  data,
  previous,
  previousError,
  compare,
  comparable,
  selected,
  onSelect,
}) {
  const id = useId().replace(/:/g, "");
  const rows = dailySeries(data, metric.key);
  const current = rows.some((row) => row.value !== null)
    ? metricValue({ ...data.totals, count: data.count }, metric.key)
    : null;
  const before =
    previous &&
    dailySeries(previous, metric.key).some((row) => row.value !== null)
      ? metricValue({ ...previous.totals, count: previous.count }, metric.key)
      : null;
  const change = comparable ? relativeChange(current, before) : null;
  const direction =
    change === null || change === 0
      ? "neutral"
      : change > 0
        ? "positive"
        : "negative";
  const Icon =
    change === null || change === 0
      ? Minus
      : change > 0
        ? TrendingUp
        : TrendingDown;
  const color =
    direction === "positive"
      ? "var(--gain)"
      : direction === "negative"
        ? "var(--loss)"
        : "var(--chart-current)";
  const series = rows.map((row) => ({
    day: row.day,
    value: numeric(row.value, metric),
  }));
  return (
    <button
      type="button"
      className={`summary-metric ${selected ? "selected" : ""}`}
      aria-pressed={selected}
      onClick={onSelect}
      title={metric.note}
    >
      <span className="summary-metric-title">
        {metric.label}
        <Info size={15} aria-hidden="true" />
      </span>
      <span className="summary-metric-result">
        <strong
          className={
            current !== null && current < 0n
              ? "cloud-loss"
              : metric.key === "profit" && current > 0n
                ? "cloud-gain"
                : undefined
          }
        >
          {formatted(current, metric)}
        </strong>
        {compare && (
          <span className={`summary-change ${direction}`}>
            <Icon size={12} aria-hidden="true" />
            {change === null
              ? "—"
              : `${change > 0 ? "+" : ""}${formatPercent(change)}`}
          </span>
        )}
      </span>
      <span className="summary-prior">
        {compare
          ? previous
            ? `vs. ${formatted(before, metric)} anterior`
            : previousError
              ? "Comparación no disponible"
              : "Cargando comparación…"
          : "Total del período seleccionado"}
      </span>
      <span className="summary-spark" aria-hidden="true">
        <ChartContainer
          config={{ value: { color } }}
          className="h-full w-full aspect-auto"
        >
          <AreaChart
            data={series}
            margin={{ top: 8, right: 0, left: 0, bottom: 0 }}
            accessibilityLayer={false}
          >
            <defs>
              <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={color} stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <Area
              dataKey="value"
              type="linear"
              stroke={color}
              strokeWidth={1.8}
              fill={`url(#spark-${id})`}
              connectNulls={false}
              isAnimationActive={false}
              dot={isolatedDot(series, "value")}
            />
          </AreaChart>
        </ChartContainer>
      </span>
    </button>
  );
}

export default function SummaryTrends({
  businessId,
  data,
  filters,
  onExplore,
}) {
  const [selected, setSelected] = useState("net");
  const [compare, setCompare] = useState(true);
  const period = previousPeriod(filters.from, filters.to);
  const result = useQuery(
    api.analytics.dashboard,
    compare
      ? {
          ...filters,
          businessId,
          from: period.from,
          to: period.to,
          includeCoverage: true,
        }
      : "skip",
  );
  const previous = result?.revision === data.revision ? result : undefined;
  const usablePrevious = previous && !previous.error ? previous : undefined;
  const metric = metrics.find((row) => row.key === selected);
  const currentSeries = dailySeries(data, selected);
  const priorSeries = dailySeries(usablePrevious, selected);
  const comparable =
    compare && comparisonReady(data) && comparisonReady(usablePrevious);
  const chartData = currentSeries.map((row, index) => ({
    day: row.day,
    previousDay: priorSeries[index]?.day,
    exactCurrent: row.value,
    exactPrevious: priorSeries[index]?.value ?? null,
    partialDay: row.partial,
    current: row.partial ? null : numeric(row.value, metric),
    partial:
      row.partial || currentSeries[index + 1]?.partial
        ? numeric(row.value, metric)
        : null,
    previous: numeric(priorSeries[index]?.value ?? null, metric),
  }));
  const hourly = data.hourly.map((row, index) => ({
    day: row.hour,
    exactCurrent: metricValue(row, selected),
    exactPrevious: usablePrevious
      ? metricValue(usablePrevious.hourly[index], selected)
      : null,
    current: numeric(metricValue(row, selected), metric),
    previous: usablePrevious
      ? numeric(metricValue(usablePrevious.hourly[index], selected), metric)
      : null,
  }));
  const hasPoints = chartData.some(
    (row) => row.exactCurrent !== null || row.exactPrevious !== null,
  );
  return (
    <section
      className="summary-trends"
      aria-label="Resultados y comparación de períodos"
    >
      <div className="summary-toolbar">
        <div>
          <h2>Resultados del período</h2>
          <p>
            {formatDay(filters.from)} — {formatDay(filters.to)}
          </p>
        </div>
        <label className="summary-compare">
          <input
            type="checkbox"
            checked={compare}
            onChange={(event) => setCompare(event.target.checked)}
          />
          Comparar con período anterior
        </label>
      </div>
      {compare && (
        <p className="summary-comparison-range">
          Comparación: {formatDay(period.from)} — {formatDay(period.to)} ·{" "}
          {period.days} días en cada período · mismos filtros
        </p>
      )}
      <div className="summary-metrics">
        {metrics.map((item) => (
          <MetricCard
            key={item.key}
            metric={item}
            {...{ data, compare, comparable }}
            previous={usablePrevious}
            previousError={previous?.error}
            selected={selected === item.key}
            onSelect={() => setSelected(item.key)}
          />
        ))}
      </div>
      {compare && (
        <p className="summary-coverage" role="status">
          {previous?.error
            ? `No se pudo calcular el período anterior: ${previous.error}`
            : !previous
              ? "Preparando el período anterior…"
              : !comparable
                ? "Comparación parcial: hay fechas sin reportes o un día en curso. Se muestran los valores disponibles, sin porcentajes de crecimiento."
                : "Variación sobre los registros disponibles. Las fechas con ventas no garantizan que todos los reportes estén completos. Una base de cero no genera un porcentaje."}
        </p>
      )}
      <Card className="summary-chart-card">
        <div className="summary-chart-heading">
          <div>
            <h3>
              {metric.label}
              <Info size={16} aria-hidden="true" />
            </h3>
            <p>{metric.note}</p>
          </div>
          <Button
            variant="ghost"
            onClick={() => onExplore({ view: "invoices" })}
          >
            Explorar facturas
          </Button>
        </div>
        <div className="summary-legend">
          <span>
            <i />
            Actual
          </span>
          {compare && (
            <span>
              <i className="previous" />
              Anterior · alineado por día del período
            </span>
          )}
          {currentSeries.some((row) => row.partial) && (
            <span>Hoy: línea discontinua, día en curso</span>
          )}
        </div>
        {hasPoints ? (
          <ChartContainer
            config={chartConfig}
            className="summary-main-chart"
            aria-label={`${metric.label} por fecha. Usa las flechas para explorar el gráfico.`}
          >
            <ComposedChart
              accessibilityLayer
              data={chartData}
              margin={{ top: 16, right: 20, left: 4, bottom: 8 }}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 5" />
              <XAxis
                dataKey="day"
                tickFormatter={shortDay}
                tickLine={false}
                axisLine={false}
                minTickGap={45}
                tickMargin={12}
              />
              <YAxis
                tickFormatter={(value) => compact(value, metric)}
                tickLine={false}
                axisLine={false}
                width={70}
                tickCount={5}
                domain={["auto", "auto"]}
                allowDecimals={metric.type !== "count"}
              />
              <ChartTooltip
                content={
                  <TrendTooltip
                    metric={metric}
                    compare={compare && !!usablePrevious}
                  />
                }
              />
              {compare && (
                <Line
                  dataKey="previous"
                  name="Anterior"
                  type="linear"
                  stroke="var(--color-previous)"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={isolatedDot(chartData, "previous")}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
              <Line
                dataKey="current"
                name="Actual"
                type="linear"
                stroke="var(--color-current)"
                strokeWidth={2.5}
                dot={isolatedDot(chartData, "current")}
                activeDot={{ r: 5 }}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="partial"
                name="Hoy · parcial"
                type="linear"
                stroke="var(--color-partial)"
                strokeWidth={2.5}
                strokeDasharray="6 5"
                dot={isolatedDot(chartData, "partial")}
                connectNulls={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ChartContainer>
        ) : (
          <p className="summary-chart-empty">
            No hay registros para graficar con estos filtros.
          </p>
        )}
        <details className="summary-table">
          <summary>Ver valores y abrir facturas por fecha</summary>
          <div>
            <table>
              <caption>{metric.label} · comparación diaria</caption>
              <thead>
                <tr>
                  <th>Fecha actual</th>
                  <th>Valor</th>
                  {compare && (
                    <>
                      <th>Fecha anterior</th>
                      <th>Valor anterior</th>
                    </>
                  )}
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {chartData.map((row) => (
                  <tr key={row.day}>
                    <th scope="row">
                      {formatDay(row.day)}
                      {row.partialDay ? " (parcial)" : ""}
                    </th>
                    <td>{formatted(row.exactCurrent, metric)}</td>
                    {compare && (
                      <>
                        <td>
                          {row.previousDay ? formatDay(row.previousDay) : "—"}
                        </td>
                        <td>{formatted(row.exactPrevious, metric)}</td>
                      </>
                    )}
                    <td>
                      <Button
                        variant="ghost"
                        disabled={row.exactCurrent === null}
                        onClick={() =>
                          onExplore({ view: "invoices", day: row.day })
                        }
                      >
                        Ver facturas
                        <span className="sr-only">
                          {" "}
                          del {formatDay(row.day)}
                        </span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Card>
      <Card className="summary-chart-card">
        <div className="summary-chart-heading">
          <div>
            <h3>Actividad por hora</h3>
            <p>
              {metric.label} en los reportes disponibles, agrupado por hora. El
              ticket promedio se pondera por facturas.
            </p>
          </div>
        </div>
        <ChartContainer
          config={chartConfig}
          className="summary-hour-chart"
          aria-label={`${metric.label} por hora`}
        >
          <BarChart
            accessibilityLayer
            data={hourly}
            margin={{ top: 16, right: 20, left: 4, bottom: 8 }}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 5" />
            <XAxis
              dataKey="day"
              tickFormatter={(hour) => `${hour}h`}
              tickLine={false}
              axisLine={false}
              minTickGap={12}
            />
            <YAxis
              tickFormatter={(value) => compact(value, metric)}
              tickLine={false}
              axisLine={false}
              width={70}
              allowDecimals={metric.type !== "count"}
            />
            <ChartTooltip
              content={
                <TrendTooltip
                  metric={metric}
                  compare={compare && !!usablePrevious}
                  hourly
                />
              }
            />
            {compare && (
              <Bar
                dataKey="previous"
                name="Anterior"
                fill="var(--color-previous)"
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              />
            )}
            <Bar
              dataKey="current"
              name="Actual"
              fill="var(--color-current)"
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
              onClick={(row) =>
                onExplore({
                  view: "invoices",
                  hour: row.payload?.day ?? row.day,
                })
              }
            />
          </BarChart>
        </ChartContainer>
        <p className="summary-chart-note">
          Selecciona una barra actual para abrir sus facturas. Los huecos en la
          serie diaria indican ausencia de reportes; no son ventas en cero.
        </p>
      </Card>
    </section>
  );
}
