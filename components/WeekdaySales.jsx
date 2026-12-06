"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card } from "./ui/card";
import { ChartContainer, ChartTooltip } from "./ui/chart";
import { weekdaySales } from "../lib/period-comparison.mjs";
import { formatMoney } from "../lib/analytics-display.mjs";

const days = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
];
const config = { sales: { label: "Ventas netas", color: "var(--chart-3)" } };
const money = (value) => (value === null ? "Sin datos" : formatMoney(value));

function SalesTooltip({ active, payload }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="summary-tooltip">
      <strong>{row.label}</strong>
      <div>
        <span>Ventas netas</span>
        <b>{money(row.total)}</b>
      </div>
      <small>
        {row.reportedDays} fechas con reportes
        {row.partial ? " · Incluye hoy, en curso" : ""}
      </small>
      {row.missingDays > 0 && (
        <small>{row.missingDays} fechas sin reportes</small>
      )}
    </div>
  );
}

export default function WeekdaySales({ data }) {
  const rows = weekdaySales(data).map((row) => ({
    ...row,
    label: days[row.weekday],
    sales: row.total === null ? null : Number(row.total) / 1000000,
  }));
  const ranked = rows
    .filter((row) => row.total !== null)
    .sort((a, b) =>
      a.total === b.total ? a.weekday - b.weekday : a.total > b.total ? -1 : 1,
    );
  const leaders = ranked.filter((row) => row.total === ranked[0]?.total);
  const incomplete = rows.some((row) => row.missingDays || row.partial);
  return (
    <Card className="summary-chart-card">
      <div className="summary-chart-heading">
        <div>
          <h3>Ventas por día de la semana</h3>
          <p>Ventas netas acumuladas con las fechas y filtros seleccionados.</p>
        </div>
      </div>
      {ranked.length ? (
        <>
          <p className="summary-chart-note">
            {ranked[0].total > 0n
              ? `Mayor venta registrada: ${leaders.map((row) => row.label).join(", ")} · ${money(ranked[0].total)}`
              : "No hay ventas netas positivas en este período."}
            {incomplete ? " · Datos parciales" : ""}
          </p>
          <ChartContainer
            config={config}
            className="summary-main-chart"
            aria-label="Ventas netas de lunes a domingo"
          >
            <BarChart
              accessibilityLayer
              data={rows}
              layout="vertical"
              margin={{ top: 8, right: 24, left: 8, bottom: 8 }}
            >
              <CartesianGrid horizontal={false} strokeDasharray="3 5" />
              <XAxis
                type="number"
                tickLine={false}
                axisLine={false}
                tickFormatter={(value) =>
                  `$ ${new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 }).format(value)}`
                }
              />
              <YAxis
                type="category"
                dataKey="label"
                width={80}
                tickLine={false}
                axisLine={false}
              />
              <ChartTooltip content={<SalesTooltip />} />
              <Bar
                dataKey="sales"
                fill="var(--color-sales)"
                radius={[0, 3, 3, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ChartContainer>
        </>
      ) : (
        <p className="summary-chart-empty">
          No hay reportes disponibles para este período.
        </p>
      )}
      <details className="summary-table">
        <summary>Ver ventas y fechas por día de la semana</summary>
        <div className="summary-value-table">
          <table>
            <caption className="sr-only">Ventas por día de la semana</caption>
            <thead>
              <tr>
                <th>Día</th>
                <th>Ventas netas</th>
                <th>Fechas con reportes</th>
                <th>Fechas sin reportes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.weekday}>
                  <th scope="row">
                    {row.label}
                    {row.partial ? " (en curso)" : ""}
                  </th>
                  <td>{money(row.total)}</td>
                  <td>{row.reportedDays}</td>
                  <td>{row.missingDays}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="summary-chart-note">
        Cada barra suma las fechas disponibles de ese día; el período puede
        contener más lunes que otros días. Las fechas sin reportes no cuentan
        como ventas en cero.
      </p>
    </Card>
  );
}
