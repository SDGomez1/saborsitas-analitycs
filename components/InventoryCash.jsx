"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "../convex/_generated/api";
import { cashDays } from "../lib/cash-comparison.mjs";
import { formatDay, formatMoney } from "../lib/analytics-display.mjs";
import { validateInventoryRange } from "../lib/inventory-insights.mjs";
import { addDays, businessDay } from "../lib/vendty-schedule.mjs";
import DateRangePicker from "./DateRangePicker.jsx";
import { Card } from "./ui/card";
import { NativeSelect } from "./ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

const money = (cents) =>
  cents === null ? "—" : formatMoney(BigInt(cents) * 10000n);

function Amounts({ row }) {
  const diff = row.difference;
  const status =
    row.shifts?.length === 0
      ? "Sin cierre"
      : diff === null
        ? "Por confirmar"
        : diff < 0
          ? "Faltante"
          : diff > 0
            ? "Sobrante"
            : "Cuadra";
  return (
    <>
      <TableCell>{money(row.salesCents)}</TableCell>
      <TableCell>{money(row.openingCents)}</TableCell>
      <TableCell>{money(row.expectedCents)}</TableCell>
      <TableCell className="font-medium">{money(row.reportedCents)}</TableCell>
      <TableCell className="font-semibold">
        {diff > 0 ? "+" : ""}
        {money(diff)}
      </TableCell>
      <TableCell
        className={
          diff < 0
            ? "text-destructive"
            : diff > 0
              ? "text-sky-700 dark:text-sky-300"
              : "text-muted-foreground"
        }
      >
        {status}
      </TableCell>
    </>
  );
}

function DayRow({ row }) {
  const [open, setOpen] = useState(false);
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <>
      <TableRow>
        <TableCell className="text-left">
          {row.shifts.length ? (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="flex cursor-pointer items-center gap-1 rounded py-1 font-medium hover:underline"
            >
              <Icon aria-hidden="true" size={16} />
              {formatDay(row.day)}
              <span className="text-xs text-muted-foreground">
                ({row.shifts.length})
              </span>
            </button>
          ) : (
            <span className="pl-5 text-muted-foreground">
              {formatDay(row.day)}
            </span>
          )}
        </TableCell>
        <Amounts row={row} />
      </TableRow>
      {open &&
        row.shifts.map((shift) => (
          <TableRow key={shift.shiftId} className="bg-muted/50">
            <TableCell className="pl-6 text-left text-xs">
              <strong>
                #{shift.shiftId} · {shift.register}
              </strong>
              <div>{shift.warehouse}</div>
              {shift.openedAt.slice(0, 10) !== row.day &&
                formatDay(shift.openedAt.slice(0, 10)) + " "}
              {shift.openedAt.slice(11, 16)} – {shift.closedAt.slice(11, 16)}
            </TableCell>
            <Amounts row={shift} />
          </TableRow>
        ))}
    </>
  );
}

function Comparison({ rows, from, to }) {
  const [filter, setFilter] = useState("all");
  const days = cashDays(rows, from, to);
  const complete = days.filter((row) => row.difference !== null);
  const sum = (key) =>
    complete.length
      ? money(complete.reduce((total, row) => total + row[key], 0))
      : "—";
  const visible = days.filter(({ difference }) => {
    if (filter === "pending") return difference === null;
    if (filter === "short") return difference < 0;
    if (filter === "over") return difference > 0;
    return true;
  });
  return (
    <>
      <div
        className="cloud-metrics"
        aria-label="Totales de días con arqueo confirmado"
      >
        {[
          ["Ventas en efectivo", "salesCents"],
          ["Efectivo esperado", "expectedCents"],
          ["Arqueo reportado", "reportedCents"],
          ["Diferencia neta", "difference"],
        ].map(([label, key]) => (
          <Card key={key} className="cloud-metric">
            <span>{label}</span>
            <strong>{sum(key)}</strong>
          </Card>
        ))}
      </div>
      <Card className="cloud-card min-w-0 p-4! sm:p-6!">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3>Detalle por día</h3>
            <p className="text-sm text-muted-foreground">
              Los totales incluyen {complete.length} de {days.length} días. Abre
              una fecha para ver los turnos.
            </p>
          </div>
          <NativeSelect
            aria-label="Filtrar días por resultado"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="all">Todos los días</option>
            <option value="short">Faltantes</option>
            <option value="over">Sobrantes</option>
            <option value="pending">Sin cierre o por confirmar</option>
          </NativeSelect>
        </div>
        {days.some((day) => day.shifts.length && day.difference === null) && (
          <p className="text-sm" role="status">
            Los arqueos en cero a las 00:00 se muestran en el detalle y quedan
            por confirmar. Esos días se excluyen de los totales.
          </p>
        )}
        <Table
          aria-label="Ventas en efectivo y arqueos diarios"
          className="text-right tabular-nums"
        >
          <TableHeader>
            <TableRow>
              {[
                "Fecha (turnos)",
                "Ventas en efectivo",
                "Apertura",
                "Esperado",
                "Arqueo reportado",
                "Diferencia",
                "Resultado",
              ].map((label, index) => (
                <TableHead
                  scope="col"
                  key={label}
                  className={index ? "text-right" : "text-left"}
                >
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((row) => (
              <DayRow row={row} key={row.day} />
            ))}
          </TableBody>
        </Table>
        {!visible.length && (
          <p role="status">No hay días con este resultado.</p>
        )}
      </Card>
    </>
  );
}

export default function InventoryCash({ businessId }) {
  const [dates, setDates] = useState(() => {
    const to = businessDay();
    return { from: addDays(to, -29), to };
  });
  const [error, setError] = useState("");
  const result = useQuery(api.cashClosures.list, { businessId, ...dates });
  function apply(next) {
    try {
      validateInventoryRange(next.from, next.to);
      setDates(next);
      setError("");
    } catch (failure) {
      setError(failure.message);
    }
  }
  return (
    <section className="grid min-w-0 gap-5" aria-label="Cierres de caja">
      <Card className="cloud-card p-6!">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2>Ventas en efectivo y cierres de caja</h2>
          <DateRangePicker
            {...dates}
            lastDay={businessDay()}
            annualPresets
            onChange={apply}
          />
        </div>
        <p>
          El efectivo esperado incluye la base de apertura, las ventas en
          efectivo y los demás movimientos de caja de Vendty. La diferencia es
          el arqueo del cajero menos el efectivo esperado.
        </p>
        <p className="text-sm text-muted-foreground">
          Los turnos se suman por fecha de cierre en Bogotá. Los datos se
          actualizan con las importaciones de Vendty.
        </p>
        {error && <p role="alert">{error}</p>}
      </Card>
      {!result ? (
        <p role="status">Consultando cierres…</p>
      ) : result.error ? (
        <p role="alert">{result.error}</p>
      ) : !result.rows.length ? (
        <Card className="cloud-card p-6!" role="status">
          No hay cierres importados para este período.
        </Card>
      ) : (
        <Comparison rows={result.rows} {...dates} />
      )}
    </section>
  );
}
