"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "../convex/_generated/api";
import { Card } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect } from "./ui/native-select";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "./ui/table";
import { formatProductName } from "../lib/analytics-display.mjs";

const number = (value) =>
  value === null
    ? "—"
    : new Intl.NumberFormat("es-CO", { maximumFractionDigits: 6 }).format(
        value,
      );
const date = (value) =>
  new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(value);
const normalize = (value) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es").trim();
const status = (row) =>
  row.difference === null
    ? "Sin comparación"
    : row.difference < 0
      ? "Faltante"
      : row.difference > 0
        ? "Sobrante"
        : "Coincide";

export default function InventoryComparison({ businessId }) {
  const [at, setAt] = useState();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const data = useQuery(api.inventory.comparison, {
    businessId,
    ...(at === undefined ? {} : { at }),
  });
  if (!data)
    return <p role="status">Comparando inventario con el conteo físico…</p>;
  if (!data.warehouse || !data.baselines.length)
    return (
      <Card className="cloud-card p-6!" role="status">
        <h2>Comparación de inventario</h2>
        <p>
          {!data.warehouse
            ? "Configura el inventario para comparar conteos."
            : "Todavía no hay conteos físicos registrados. Se necesitan dos conteos de un producto para comparar su saldo."}
        </p>
      </Card>
    );
  const comparable = data.rows.filter((row) => row.difference !== null);
  const rows = data.rows
    .filter((row) => {
      if (!normalize(`${row.name} ${row.code}`).includes(normalize(search)))
        return false;
      if (filter === "mismatch")
        return row.difference !== null && row.difference !== 0;
      if (filter === "shortage")
        return row.difference !== null && row.difference < 0;
      if (filter === "surplus")
        return row.difference !== null && row.difference > 0;
      if (filter === "review") return row.issues.length > 0;
      return true;
    })
    .sort((a, b) => {
      if (a.difference === null || b.difference === null)
        return a.difference === b.difference
          ? a.name.localeCompare(b.name, "es")
          : a.difference === null
            ? 1
            : -1;
      return (
        Math.abs(b.difference) - Math.abs(a.difference) ||
        a.name.localeCompare(b.name, "es")
      );
    });
  const provisional = comparable.some((row) => row.issues.length > 0);
  return (
    <section
      className="grid min-w-0 gap-5"
      aria-label="Comparación de inventario"
    >
      <Card className="cloud-card p-6!">
        <h2>Calculado vs. conteo físico</h2>
        <p>
          Inventario en {data.warehouse}, justo antes del conteo seleccionado.
          Fechas y horas de Bogotá.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="comparison-baseline">
              Conteo físico a comparar
            </Label>
            <NativeSelect
              id="comparison-baseline"
              className="h-11"
              value={data.at}
              onChange={(event) => setAt(Number(event.target.value))}
            >
              {data.baselines.map((value) => (
                <option key={value} value={value}>
                  {date(value)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label htmlFor="comparison-search">Buscar producto o código</Label>
            <Input
              id="comparison-search"
              className="h-11"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="comparison-filter">Mostrar</Label>
            <NativeSelect
              id="comparison-filter"
              className="h-11"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="all">Todos los productos contados</option>
              <option value="mismatch">Con diferencias</option>
              <option value="shortage">Faltantes</option>
              <option value="surplus">Sobrantes</option>
              <option value="review">Datos pendientes</option>
            </NativeSelect>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Un conteo al cierre se registra a las 00:00 del día siguiente.
          Calculado = conteo anterior + entradas − ventas y consumo + ajustes,
          hasta antes del nuevo conteo.
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Diferencia = físico − calculado. Las cifras se recalculan con las
          ventas y equivalencias disponibles; esta vista no modifica el
          inventario.
        </p>
      </Card>
      <div
        className="cloud-metrics"
        aria-label="Resumen del conteo seleccionado"
      >
        {[
          [
            "Productos con diferencias",
            number(comparable.filter((row) => row.difference !== 0).length),
            `${comparable.length} de ${data.rows.length} productos comparables.`,
          ],
          [
            "Unidades faltantes",
            comparable.length
              ? number(
                  comparable.reduce(
                    (sum, row) => sum + Math.max(0, -row.difference),
                    0,
                  ),
                )
              : "—",
            "Físico menor que calculado.",
          ],
          [
            "Unidades sobrantes",
            comparable.length
              ? number(
                  comparable.reduce(
                    (sum, row) => sum + Math.max(0, row.difference),
                    0,
                  ),
                )
              : "—",
            "Físico mayor que calculado.",
          ],
          [
            "Productos con datos pendientes",
            number(data.rows.filter((row) => row.issues.length).length),
            "Revisa el detalle de cada producto.",
          ],
        ].map(([label, value, note]) => (
          <Card className="cloud-metric" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{note}</small>
          </Card>
        ))}
      </div>
      <Card className="cloud-card min-w-0 p-4! sm:p-6!">
        <h3>Diferencias por producto</h3>
        {provisional && (
          <p role="status" className="my-3">
            Resultados provisionales: hay datos incompletos. Una diferencia
            puede deberse a ventas o compras pendientes de registrar.
          </p>
        )}
        {!comparable.length && (
          <p role="status" className="my-3">
            Ningún producto de este conteo tiene un conteo anterior. Todavía no
            se puede calcular una diferencia.
          </p>
        )}
        <Table aria-label="Inventario calculado y físico por producto">
          <TableHeader>
            <TableRow>
              {[
                "Producto",
                "Conteo anterior",
                "Entradas",
                "Ventas / consumo",
                "Ajustes",
                "Calculado",
                "Físico",
                "Diferencia",
                "Resultado",
              ].map((label) => (
                <TableHead scope="col" key={label}>
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.code}>
                <TableCell>
                  <strong>{formatProductName(row.name)}</strong>
                  <small className="block text-muted-foreground">
                    {row.code}
                  </small>
                </TableCell>
                <TableCell>
                  {number(row.previous?.quantity ?? null)}
                  {row.previous && (
                    <small className="block text-muted-foreground">
                      {date(row.previous.at)}
                    </small>
                  )}
                </TableCell>
                <TableCell>{number(row.received)}</TableCell>
                <TableCell>{number(row.sold)}</TableCell>
                <TableCell>{number(row.adjustments)}</TableCell>
                <TableCell>{number(row.expected)}</TableCell>
                <TableCell>{number(row.actual)}</TableCell>
                <TableCell
                  className={
                    row.difference < 0
                      ? "cloud-loss font-semibold"
                      : row.difference > 0
                        ? "cloud-gain font-semibold"
                        : ""
                  }
                >
                  {row.difference > 0 ? "+" : ""}
                  {number(row.difference)}
                </TableCell>
                <TableCell className="max-w-72 whitespace-normal">
                  <strong>
                    {status(row)}
                    {row.difference !== null && row.issues.length > 0
                      ? " · provisional"
                      : ""}
                  </strong>
                  {row.issues.map((issue) => (
                    <small className="block" key={issue}>
                      {issue}
                    </small>
                  ))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!rows.length && (
          <p className="mt-4" role="status">
            No hay productos que coincidan con los filtros.
          </p>
        )}
      </Card>
    </section>
  );
}
