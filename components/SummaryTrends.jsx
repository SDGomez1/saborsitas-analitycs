"use client";

import { useId, useState } from "react";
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
import {
  Info,
  TrendingDown,
  TrendingUp,
  Minus,
  ChartNoAxesCombined,
  ChartColumn,
  Table2,
} from "lucide-react";
import { Card } from "./ui/card";
import WeekdaySales from "./WeekdaySales";
import { Button } from "./ui/button";
import { ChartContainer, ChartTooltip } from "./ui/chart";
import {
  comparisonReady,
  dailySeries,
  groupedComparison,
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
    note: "Promedio ponderado por facturas, con impuestos y sin propinas.",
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
  partial: { label: "Período en curso", color: "var(--chart-current)" },
};
const shortDay = (value) =>
  new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
const numeric = (value, metric) =>
  value == null
    ? null
    : Number(value) / (metric.type === "count" ? 1 : 1000000);
const formatted = (value, metric) =>
  value == null
    ? "Sin datos"
    : metric.type === "money"
      ? formatMoney(value)
      : metric.type === "quantity"
        ? formatQuantity(Number(value) / 1000000)
        : formatNumber(Number(value));
const compact = (value, metric) =>
  `${metric.type === "money" ? "$ " : ""}${new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 }).format(value)}`;
const dateRange = (from, to) =>
  !from
    ? "Sin período"
    : from === to || !to
      ? formatDay(from)
      : `${from.slice(0, 4) === to.slice(0, 4) ? shortDay(from) : formatDay(from)} – ${formatDay(to)}`;
const dateTime = (value) =>
  value
    ? new Intl.DateTimeFormat("es-CO", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "America/Bogota",
      }).format(new Date(value))
    : "Sin fecha verificada";
const outcomeClass = (value, metric) =>
  value != null && value < 0n
    ? "cloud-loss"
    : metric.key === "profit" && value > 0n
      ? "cloud-gain"
      : undefined;

function Help({ label, children }) {
  return (
    <details className="summary-help">
      <summary aria-label={label}>
        <Info size={15} aria-hidden="true" />
      </summary>
      <div>{children}</div>
    </details>
  );
}

function ChangePill({ value }) {
  const direction =
    value === null || value === 0
      ? "neutral"
      : value > 0
        ? "positive"
        : "negative";
  const Icon =
    value === null || value === 0
      ? Minus
      : value > 0
        ? TrendingUp
        : TrendingDown;
  return (
    <span className={`summary-change ${direction}`}>
      <Icon size={12} aria-hidden="true" />
      {value === null ? "—" : `${value > 0 ? "+" : ""}${formatPercent(value)}`}
    </span>
  );
}

function TrendTooltip({
  active,
  payload,
  metric,
  showCurrent = true,
  showPrevious = false,
  hourly = false,
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="summary-tooltip">
      <strong>
        {hourly
          ? `${row.day}:00–${row.day}:59`
          : dateRange(row.day, row.endDay)}
        {row.partialDay ? " · En curso" : ""}
      </strong>
      {showCurrent && (
        <div>
          <span>
            <i />
            Actual
          </span>
          <b>{formatted(row.exactCurrent, metric)}</b>
        </div>
      )}
      {showPrevious && (
        <div>
          <span>
            <i className="previous" />
            {hourly
              ? "Anterior"
              : dateRange(row.previousDay, row.previousEndDay)}
          </span>
          <b>{formatted(row.exactPrevious, metric)}</b>
        </div>
      )}
      {row.missingDays > 0 && (
        <small>
          {row.missingDays} fechas sin reportes en el período actual.
        </small>
      )}
      {showPrevious && row.previousMissingDays > 0 && (
        <small>
          {row.previousMissingDays} fechas sin reportes en el período anterior.
        </small>
      )}
    </div>
  );
}

function SparkTooltip({ active, payload, metric }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="summary-tooltip summary-spark-tooltip">
      <strong>
        {formatDay(row.day)}
        {row.partial ? " · En curso" : ""}
      </strong>
      <b>{formatted(row.exact, metric)}</b>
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
  const color =
    change === null || change === 0
      ? "var(--chart-current)"
      : change > 0
        ? "var(--gain)"
        : "var(--loss)";
  const series = rows.map((row) => ({
    ...row,
    exact: row.value,
    value: numeric(row.value, metric),
  }));
  return (
    <article
      className={`summary-metric ${selected ? "selected" : ""}`}
      aria-label={metric.label}
    >
      <div className="summary-metric-title">
        <button type="button" aria-pressed={selected} onClick={onSelect}>
          {metric.label}
        </button>
        <Help label={`Acerca de ${metric.label}`}>{metric.note}</Help>
      </div>
      <button
        type="button"
        className="summary-metric-select"
        aria-pressed={selected}
        aria-label={`Ver gráfico de ${metric.label}: ${formatted(current, metric)}`}
        onClick={onSelect}
      >
        <span className="summary-metric-result">
          <strong className={outcomeClass(current, metric)}>
            {formatted(current, metric)}
          </strong>
          {compare && <ChangePill value={change} />}
        </span>
        <span className="summary-prior">
          {compare
            ? previous
              ? `vs. ${formatted(before, metric)} anterior`
              : previousError
                ? "Comparación no disponible"
                : "Cargando comparación…"
            : "Total del período"}
        </span>
      </button>
      <div className="summary-spark">
        <ChartContainer
          config={{ value: { color } }}
          className="h-full w-full aspect-auto"
          aria-label={`Tendencia diaria de ${metric.label}. Usa las flechas para consultar valores.`}
        >
          <AreaChart
            accessibilityLayer
            data={series}
            margin={{ top: 8, right: 4, left: 4, bottom: 0 }}
          >
            <defs>
              <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={color} stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <ChartTooltip
              content={<SparkTooltip metric={metric} />}
              allowEscapeViewBox={{ x: false, y: true }}
            />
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
      </div>
    </article>
  );
}

function PeriodTable({ rows, metric, showCurrent, showPrevious, onExplore }) {
  return (
    <div className="summary-value-table">
      <table>
        <caption>{metric.label} · valores por intervalo</caption>
        <thead>
          <tr>
            <th>Período actual</th>
            {showCurrent && <th>Valor actual</th>}
            {showPrevious && (
              <>
                <th>Período anterior</th>
                <th>Valor anterior</th>
              </>
            )}
            <th>Detalle</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.day}>
              <th scope="row">
                {dateRange(row.day, row.endDay)}
                {row.partialDay ? " (en curso)" : ""}
                {row.missingDays > 0 && (
                  <small>{row.missingDays} fechas sin reportes</small>
                )}
              </th>
              {showCurrent && (
                <td className={outcomeClass(row.exactCurrent, metric)}>
                  {formatted(row.exactCurrent, metric)}
                </td>
              )}
              {showPrevious && (
                <>
                  <td>{dateRange(row.previousDay, row.previousEndDay)}</td>
                  <td>{formatted(row.exactPrevious, metric)}</td>
                </>
              )}
              <td>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onExplore({
                      view: "invoices",
                      from: row.day,
                      to: row.endDay,
                    })
                  }
                >
                  Ver facturas
                  <span className="sr-only">
                    {" "}
                    de {dateRange(row.day, row.endDay)}
                  </span>
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Breakdown({
  dimension,
  data,
  previous,
  metric,
  compare,
  comparable,
  onExplore,
}) {
  const [expanded, setExpanded] = useState(false);
  const currentRows = new Map(
    (data.breakdownRows ?? []).map((row) => [row.key, row]),
  );
  const priorRows = new Map(
    (previous?.breakdownRows ?? []).map((row) => [row.key, row]),
  );
  const rows = [...new Set([...currentRows.keys(), ...priorRows.keys()])]
    .map((key) => {
      const current = currentRows.get(key),
        before = priorRows.get(key);
      const currentValue = current
        ? metricValue(current, metric.key)
        : comparisonReady(data)
          ? metricValue({}, metric.key)
          : null;
      const priorValue = before
        ? metricValue(before, metric.key)
        : comparisonReady(previous)
          ? metricValue({}, metric.key)
          : null;
      return {
        key,
        label: current?.label ?? before?.label ?? key,
        current: currentValue,
        previous: priorValue,
        change: comparable ? relativeChange(currentValue, priorValue) : null,
      };
    })
    .sort((a, b) => {
      const left =
        a.current == null ? -1n : a.current < 0n ? -a.current : a.current;
      const right =
        b.current == null ? -1n : b.current < 0n ? -b.current : b.current;
      return left === right
        ? a.label.localeCompare(b.label)
        : left > right
          ? -1
          : 1;
    });
  const visible = expanded ? rows : rows.slice(0, 12);
  const maximum = rows.reduce(
    (max, row) =>
      row.current == null
        ? max
        : (row.current < 0n ? -row.current : row.current) > max
          ? row.current < 0n
            ? -row.current
            : row.current
          : max,
    1n,
  );
  return (
    <Card className="summary-chart-card">
      <div className="summary-chart-heading">
        <h3>
          {metric.label} por{" "}
          {dimension === "warehouse" ? "almacén" : "medio de pago"}
        </h3>
        <Help label="Cómo leer el desglose">
          Resultados del período con los filtros activos. Ordenados por magnitud
          del valor actual. Un pago mixto conserva su etiqueta; no se reparte
          entre medios. El ticket se pondera por facturas.
        </Help>
      </div>
      {rows.length ? (
        <div className="summary-value-table">
          <table>
            <caption className="sr-only">Desglose de {metric.label}</caption>
            <thead>
              <tr>
                <th>
                  {dimension === "warehouse" ? "Almacén" : "Medio de pago"}
                </th>
                <th>Actual</th>
                {compare && (
                  <>
                    <th>Anterior</th>
                    <th>Variación</th>
                  </>
                )}
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.key}>
                  <th scope="row">
                    {row.label}
                    <span
                      className="summary-breakdown-track"
                      aria-hidden="true"
                    >
                      <i
                        style={{
                          width: `${row.current == null ? 0 : Number(((row.current < 0n ? -row.current : row.current) * 10000n) / maximum) / 100}%`,
                        }}
                      />
                    </span>
                  </th>
                  <td className={outcomeClass(row.current, metric)}>
                    {formatted(row.current, metric)}
                  </td>
                  {compare && (
                    <>
                      <td>{formatted(row.previous, metric)}</td>
                      <td>
                        <ChangePill value={row.change} />
                      </td>
                    </>
                  )}
                  <td>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        onExplore({ view: "invoices", [dimension]: row.key })
                      }
                    >
                      Ver facturas<span className="sr-only">: {row.label}</span>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="summary-chart-empty">
          No hay registros para este desglose.
        </p>
      )}
      {rows.length > 12 && (
        <div className="summary-chart-footer">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Ver principales" : `Ver los ${rows.length} resultados`}
          </Button>
        </div>
      )}
    </Card>
  );
}

export default function SummaryTrends({
  previous: result,
  data,
  filters,
  onExplore,
  options,
}) {
  const [selected, setSelected] = useState("net");
  const [chartType, setChartType] = useState("line");
  const [visibility, setVisibility] = useState("both");
  const {
    comparison = "previous",
    interval = "day",
    breakdown = "none",
  } = options ?? {};
  const compare = comparison === "previous";
  const period = previousPeriod(filters.from, filters.to);
  const previous =
    compare && (result?.error || result?.revision === data.revision)
      ? result
      : undefined;
  const usablePrevious = previous && !previous.error ? previous : undefined;
  const metric = metrics.find((row) => row.key === selected);
  const comparable =
    compare && comparisonReady(data) && comparisonReady(usablePrevious);
  const showCurrent = !compare || visibility !== "previous";
  const showPrevious = compare && visibility !== "current";
  const groups = groupedComparison(data, usablePrevious, selected, interval);
  const chartData = groups.map((row, index) => ({
    ...row,
    exactCurrent: row.currentValue,
    exactPrevious: row.previousValue,
    partialDay: row.partial,
    current:
      row.partial && chartType === "line"
        ? null
        : numeric(row.currentValue, metric),
    partial:
      row.partial || groups[index + 1]?.partial
        ? numeric(row.currentValue, metric)
        : null,
    previous: numeric(row.previousValue, metric),
  }));
  const hourly = data.hourly
    .map((row, index) => ({
      day: row.hour,
      exactCurrent: metricValue(row, selected),
      exactPrevious: usablePrevious
        ? metricValue(usablePrevious.hourly[index], selected)
        : null,
      current: numeric(metricValue(row, selected), metric),
      previous: usablePrevious
        ? numeric(metricValue(usablePrevious.hourly[index], selected), metric)
        : null,
    }))
    .filter(
      (_, index) =>
        metricValue(data.hourly[index], "count") > 0n ||
        (usablePrevious &&
          metricValue(usablePrevious.hourly[index], "count") > 0n),
    );
  const hasPoints = chartData.some(
    (row) =>
      (showCurrent && row.exactCurrent !== null) ||
      (showPrevious && row.exactPrevious !== null),
  );
  const toggleCurrent = () =>
    setVisibility((value) => (value === "both" ? "previous" : "both"));
  const togglePrevious = () =>
    setVisibility((value) => (value === "both" ? "current" : "both"));
  const freshness = data.freshness;
  const exploreChart = (target) => {
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches)
      onExplore(target);
  };
  return (
    <section
      className="summary-trends"
      aria-label="Resultados y comparación de períodos"
    >
      <div className="summary-period-context">
        <p>
          {dateRange(filters.from, filters.to)}
          {compare && <> · vs. {dateRange(period.from, period.to)}</>}
        </p>
        <Help label="Cómo se calcula la comparación">
          Se conservan los filtros en ambos períodos de {period.days} días. Los
          intervalos anteriores cubren las mismas posiciones y cantidad de días
          que los actuales. No se presentan porcentajes con días sin reportes,
          períodos en curso o una base de cero. Las fechas con ventas no
          garantizan reportes completos.
        </Help>
      </div>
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
      {!compare && !comparisonReady(data) && (
        <p className="summary-coverage" role="status">
          Totales parciales · Hay fechas sin reportes o un período en curso.
          Los días sin reportes no representan ventas en cero.
        </p>
      )}
      {compare && (!previous || previous.error || !comparable) && (
        <p className="summary-coverage" role="status">
          {previous?.error
            ? `Comparación no disponible: ${previous.error}`
            : !previous
              ? "Preparando el período anterior…"
              : "Comparación parcial · Hay fechas sin reportes o un período en curso; no se calcula crecimiento."}
        </p>
      )}
      <Card className="summary-chart-card">
        <div className="summary-chart-heading">
          <div className="summary-chart-title">
            <h3>{metric.label}</h3>
            <Help label={`Acerca del gráfico de ${metric.label}`}>
              {metric.note} Los huecos representan fechas sin reportes, no
              ventas en cero. Los intervalos en curso se señalan con línea
              discontinua o en la tabla.
            </Help>
          </div>
          <div className="summary-chart-actions">
            <div
              className="summary-chart-types"
              role="group"
              aria-label="Tipo de gráfico"
            >
              {[
                ["line", "Línea", ChartNoAxesCombined],
                ["bar", "Barras", ChartColumn],
                ["table", "Tabla", Table2],
              ].map(([key, label, Icon]) => (
                <Button
                  type="button"
                  key={key}
                  size="sm"
                  variant={chartType === key ? "secondary" : "ghost"}
                  aria-pressed={chartType === key}
                  onClick={() => setChartType(key)}
                >
                  <Icon aria-hidden="true" />
                  {label}
                </Button>
              ))}
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onExplore({ view: "invoices" })}
            >
              Explorar facturas
            </Button>
          </div>
        </div>
        <div
          className="summary-legend"
          role="group"
          aria-label="Series visibles"
        >
          <button
            type="button"
            aria-pressed={showCurrent}
            disabled={!compare || (showCurrent && !showPrevious)}
            onClick={toggleCurrent}
          >
            <i />
            Actual
          </button>
          {compare && (
            <button
              type="button"
              aria-pressed={showPrevious}
              disabled={showPrevious && !showCurrent}
              onClick={togglePrevious}
            >
              <i className="previous" />
              Anterior
            </button>
          )}
          <span>
            {interval === "day"
              ? "Por día"
              : interval === "week"
                ? "Por semana"
                : "Por mes"}
            {groups.some((row) => row.partial) ? " · Intervalo en curso" : ""}
          </span>
        </div>
        {chartType === "table" ? (
          <PeriodTable
            rows={chartData}
            {...{ metric, showCurrent, showPrevious, onExplore }}
          />
        ) : hasPoints ? (
          <ChartContainer
            config={chartConfig}
            className="summary-main-chart"
            aria-label={`${metric.label} por ${interval === "day" ? "día" : interval === "week" ? "semana" : "mes"}. Usa las flechas para consultar valores.`}
          >
            <ComposedChart
              accessibilityLayer
              data={chartData}
              margin={{ top: 16, right: 20, left: 4, bottom: 8 }}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 5" />
              <XAxis
                dataKey="day"
                tickFormatter={
                  filters.from.slice(0, 4) === filters.to.slice(0, 4)
                    ? shortDay
                    : formatDay
                }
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
                allowDecimals={metric.type !== "count"}
              />
              <ChartTooltip
                content={
                  <TrendTooltip
                    metric={metric}
                    showCurrent={showCurrent}
                    showPrevious={showPrevious && !!usablePrevious}
                  />
                }
              />
              {chartType === "bar" ? (
                <>
                  {showPrevious && (
                    <Bar
                      dataKey="previous"
                      name="Anterior"
                      fill="var(--color-previous)"
                      radius={[3, 3, 0, 0]}
                      isAnimationActive={false}
                    />
                  )}{" "}
                  {showCurrent && (
                    <Bar
                      dataKey="current"
                      name="Actual"
                      fill="var(--color-current)"
                      radius={[3, 3, 0, 0]}
                      isAnimationActive={false}
                      onClick={(item) => {
                        const row = item.payload ?? item;
                        exploreChart({
                          view: "invoices",
                          from: row.day,
                          to: row.endDay,
                        });
                      }}
                    />
                  )}
                </>
              ) : (
                <>
                  {showPrevious && (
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
                  )}{" "}
                  {showCurrent && (
                    <>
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
                        name="En curso"
                        type="linear"
                        stroke="var(--color-partial)"
                        strokeWidth={2.5}
                        strokeDasharray="6 5"
                        dot={isolatedDot(chartData, "partial")}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    </>
                  )}
                </>
              )}
            </ComposedChart>
          </ChartContainer>
        ) : (
          <p className="summary-chart-empty">
            No hay valores disponibles para las series visibles.
          </p>
        )}
        {chartType !== "table" && (
          <details className="summary-table">
            <summary>Ver valores y abrir facturas por intervalo</summary>
            <PeriodTable
              rows={chartData}
              {...{ metric, showCurrent, showPrevious, onExplore }}
            />
          </details>
        )}
      </Card>
      {breakdown !== "none" && (
        <Breakdown
          key={`${breakdown}:${selected}:${filters.from}:${filters.to}`}
          dimension={breakdown}
          {...{ data, metric, compare, comparable, onExplore }}
          previous={usablePrevious}
        />
      )}
      <Card className="summary-chart-card">
        <div className="summary-chart-heading">
          <div className="summary-chart-title">
            <h3>Actividad por hora</h3>
            <Help label="Acerca de la actividad por hora">
              {metric.label} en los reportes disponibles. Se suman todas las
              fechas seleccionadas; el ticket se pondera por facturas. Las
              series visibles coinciden con las del gráfico principal.
            </Help>
          </div>
          <span className="summary-caption">{metric.label}</span>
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
                  showCurrent={showCurrent}
                  showPrevious={showPrevious && !!usablePrevious}
                  hourly
                />
              }
            />
            {showPrevious && (
              <Bar
                dataKey="previous"
                name="Anterior"
                fill="var(--color-previous)"
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              />
            )}{" "}
            {showCurrent && (
              <Bar
                dataKey="current"
                name="Actual"
                fill="var(--color-current)"
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
                onClick={(row) =>
                  exploreChart({
                    view: "invoices",
                    hour: row.payload?.day ?? row.day,
                  })
                }
              />
            )}
          </BarChart>
        </ChartContainer>
        <details className="summary-table">
          <summary>Ver valores y facturas por hora</summary>
          <div className="summary-value-table">
            <table>
              <caption className="sr-only">{metric.label} por hora</caption>
              <thead>
                <tr>
                  <th>Hora</th>
                  {showCurrent && <th>Actual</th>}
                  {showPrevious && <th>Anterior</th>}
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {hourly.map((row) => (
                  <tr key={row.day}>
                    <th scope="row">
                      {row.day}:00–{row.day}:59
                    </th>
                    {showCurrent && (
                      <td>{formatted(row.exactCurrent, metric)}</td>
                    )}
                    {showPrevious && (
                      <td>{formatted(row.exactPrevious, metric)}</td>
                    )}
                    <td>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          onExplore({ view: "invoices", hour: row.day })
                        }
                      >
                        Ver facturas
                        <span className="sr-only"> de las {row.day}:00</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Card>
      <WeekdaySales data={data} />
      {freshness && (
        <div className="summary-freshness">
          <span>
            Último corte de ventas {dateTime(freshness.salesThrough)} · Gmail{" "}
            {dateTime(freshness.gmailLastSyncAt)}
          </span>
          <Help label="Fechas de actualización de las fuentes">
            <p>Corte de ventas: {dateTime(freshness.salesThrough)}.</p>
            <p>
              Última sincronización completa de Gmail:{" "}
              {dateTime(freshness.gmailLastSyncAt)}
              {freshness.gmailStatus ? ` (${freshness.gmailStatus})` : ""}.
            </p>
            <p>
              Cobertura de ventas actualizada:{" "}
              {dateTime(freshness.salesCoverageUpdatedAt)}. Importación
              registrada: {dateTime(freshness.salesImportCreatedAt)}.
            </p>
            <p>
              Estas fechas pertenecen a las fuentes; cambiar filtros o volver a
              dibujar un gráfico no sincroniza ventas ni correos.
            </p>
          </Help>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onExplore({ view: "connections" })}
          >
            Ver conexiones
          </Button>
        </div>
      )}
    </section>
  );
}
