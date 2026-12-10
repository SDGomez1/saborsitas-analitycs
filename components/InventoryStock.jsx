"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "../convex/_generated/api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Card } from "./ui/card";
import { NativeSelect } from "./ui/native-select";
import { Plus, X } from "lucide-react";
import ProductSortHeader from "./ProductSortHeader";
import { sortProductRows } from "../lib/product-sort.mjs";
import { formatProductName } from "../lib/analytics-display.mjs";

const number = (value) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(
        value,
      );
const date = (value) =>
  value
    ? new Intl.DateTimeFormat("es-CO", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "America/Bogota",
      }).format(value)
    : "Sin sincronización";
const codeGroup = (code) =>
  String(code)
    .trim()
    .toUpperCase()
    .match(/^(AA|B|[A-Z]+)/)?.[0] ?? "Sin grupo";

function StockTable({ data }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [category, setCategory] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState({ key: "name", direction: "asc" });
  const categories = [
    ...new Set(data.stock.products.map((row) => codeGroup(row.code))),
  ].sort((a, b) => a.localeCompare(b, "es"));
  const normalize = (value) =>
    value
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLocaleLowerCase("es")
      .trim();
  const rows = sortProductRows(
    data.stock.products
      .map((row) => ({ ...row, name: formatProductName(row.name) }))
      .filter((row) => {
        if (category && codeGroup(row.code) !== category) return false;
        if (!normalize(`${row.name} ${row.code}`).includes(normalize(search)))
          return false;
        if (filter === "counted") return row.available !== null;
        if (filter === "positive")
          return row.available !== null && row.available > 0;
        if (filter === "empty") return row.available === 0;
        if (filter === "negative")
          return row.available !== null && row.available < 0;
        if (filter === "uncounted") return !row.count;
        if (filter === "incoming") return row.incoming > 0;
        return true;
      })
      .map((row) => ({
        ...row,
        initial: row.count?.quantity ?? null,
      })),
    sort,
  );
  const columns = [
    ["name", "Producto"],
    ["available", "Saldo"],
    ["initial", "Inicial"],
    ["received", "Recibido"],
    ["sold", "Vendido"],
  ];
  const filters = [
    ["all", "Todos"],
    ["counted", "Con conteo"],
    ["positive", "Saldo positivo"],
    ["empty", "Sin existencias"],
    ["negative", "Saldo negativo"],
    ["uncounted", "Sin conteo"],
    ["incoming", "Entradas pendientes"],
  ];
  const chips = [
    search && { label: search, clear: () => setSearch("") },
    filter !== "all" && {
      label: filters.find(([key]) => key === filter)[1],
      clear: () => setFilter("all"),
    },
    category && {
      label: `Categoría: ${category}`,
      clear: () => setCategory(""),
    },
  ].filter(Boolean);
  return (
    <Card
      className="cloud-card min-w-0 p-4! sm:p-6!"
      aria-label="Inventario por producto"
    >
      <h3>Inventario actual</h3>
      <section
        className="summary-controls inventory-controls mt-4"
        aria-label="Filtros de inventario"
      >
        <div className="summary-controls-main">
          <div className="summary-control-field">
            <Label className="sr-only" htmlFor="inventory-search">
              Buscar producto o código
            </Label>
            <Input
              id="inventory-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar producto o código"
            />
          </div>
          <div className="summary-control-field">
            <Label className="sr-only" htmlFor="inventory-sort">
              Ordenar por
            </Label>
            <NativeSelect
              id="inventory-sort"
              value={sort.key}
              onChange={(event) =>
                setSort({ ...sort, key: event.target.value })
              }
            >
              {columns.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="summary-control-field">
            <Label className="sr-only" htmlFor="inventory-direction">
              Orden
            </Label>
            <NativeSelect
              id="inventory-direction"
              value={sort.direction}
              onChange={(event) =>
                setSort({ ...sort, direction: event.target.value })
              }
            >
              <option value="asc">
                {sort.key === "name" ? "A → Z" : "Menor a mayor"}
              </option>
              <option value="desc">
                {sort.key === "name" ? "Z → A" : "Mayor a menor"}
              </option>
            </NativeSelect>
          </div>
          <Button
            type="button"
            variant="outline"
            className="summary-filter-trigger"
            aria-expanded={filtersOpen}
            aria-controls="inventory-filter-panel"
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <Plus size={15} aria-hidden="true" />
            Filtros
            {chips.length > 0 && (
              <span className="summary-filter-count">{chips.length}</span>
            )}
          </Button>
        </div>
        <div id="inventory-filter-panel" hidden={!filtersOpen}>
          <div className="summary-filter-fields">
            <div>
              <Label htmlFor="inventory-category">Categoría</Label>
              <NativeSelect
                id="inventory-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="">Todas</option>
                {categories.map((group) => (
                  <option key={group} value={group}>
                    {group}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="inventory-filter">Estado</Label>
              <NativeSelect
                id="inventory-filter"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                {filters.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <div className="summary-controls-secondary">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch("");
                setFilter("all");
                setCategory("");
                setSort({ key: "name", direction: "asc" });
              }}
            >
              Restablecer
            </Button>
          </div>
        </div>
        {chips.length > 0 && (
          <div className="summary-filter-chips" aria-label="Filtros aplicados">
            {chips.map((chip, index) => (
              <Button
                key={index}
                type="button"
                variant="outline"
                size="sm"
                onClick={chip.clear}
                aria-label={`Quitar filtro: ${chip.label}`}
              >
                {chip.label}
                <X size={12} aria-hidden="true" />
              </Button>
            ))}
          </div>
        )}
      </section>
      <p role="status" className="mb-3 text-sm text-muted-foreground">
        {rows.length} de {data.stock.products.length} productos
      </p>
      <ul
        className="grid gap-3 md:hidden"
        aria-label="Inventario por producto en móvil"
      >
        {rows.map((row) => (
          <li key={row.code} className="min-w-0 rounded-xl border p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h4 className="font-semibold wrap-anywhere">{row.name}</h4>
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  {row.code}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <span className="text-xs text-muted-foreground">Saldo</span>
                <strong className="block text-2xl tabular-nums">
                  {number(row.available)}
                </strong>
              </div>
            </div>
            <p className="mt-2 text-xs">
              {!row.count
                ? "Falta conteo inicial"
                : row.available < 0
                  ? "Saldo negativo: revisar movimientos"
                  : row.gaps.length
                    ? "Faltan reportes de ventas"
                    : !row.reliable || data.stale || data.hasReview
                      ? "Saldo provisional"
                      : "Saldo calculado"}
            </p>
            <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
              {[
                ["Inicial", row.initial],
                ["Recibido", row.received],
                ["Vendido", row.sold],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-medium tabular-nums">{number(value)}</dd>
                </div>
              ))}
            </dl>
            <details className="mt-2 border-t">
              <summary className="cursor-pointer py-3 text-sm font-medium">
                Detalles
              </summary>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[
                  [
                    "Fecha del conteo",
                    row.count ? date(row.count.at) : "Sin conteo",
                  ],
                  ["Consumo interno", number(row.internal)],
                  ["Devuelto", number(row.returned)],
                ].map(([label, value]) => (
                  <div className="min-w-0" key={label}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="wrap-anywhere">{value}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </li>
        ))}
      </ul>
      <div
        className="inventory-desktop-scroll hidden md:block"
        role="region"
        aria-label="Tabla de inventario con desplazamiento"
        tabIndex={0}
      >
        <table className="inventory-desktop-table w-full text-left text-sm">
          <caption className="sr-only">Inventario por producto</caption>
          <thead>
            <tr>
              {columns.map(([key, label]) => (
                <ProductSortHeader
                  key={key}
                  column={key}
                  sort={sort}
                  onSort={setSort}
                >
                  {label}
                </ProductSortHeader>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.code} className="border-t">
                <th scope="row" className="p-2 font-normal">
                  <span className="inventory-product-name">{row.name}</span>
                  <small className="inventory-product-code">{row.code}</small>
                  <small className="inventory-product-status">
                    {!row.count
                      ? "Falta conteo inicial"
                      : row.gaps.length
                        ? "Faltan reportes de ventas"
                        : !row.reliable || data.stale || data.hasReview
                          ? "Saldo provisional"
                          : "Saldo calculado"}
                  </small>
                  {row.available < 0 && (
                    <p>Saldo negativo: revisar conteos y movimientos.</p>
                  )}
                </th>
                <td
                  className={`inventory-balance p-2 text-lg font-semibold${row.available < 0 ? " text-destructive" : ""}`}
                >
                  {number(row.available)}
                </td>
                <td className="p-2">
                  {number(row.count?.quantity)}
                  {row.count && (
                    <>
                      <br />
                      <small>{date(row.count.at)}</small>
                    </>
                  )}
                </td>
                <td className="p-2">{number(row.received)}</td>
                <td className="p-2">
                  {number(row.sold)}
                  <br />
                  <small>
                    Interno: {number(row.internal)}
                    <br />
                    Devuelto: {number(row.returned)}
                  </small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>No hay productos que coincidan con los filtros.</p>}
      <footer className="mt-4 border-t pt-3 text-sm text-muted-foreground">
        <p>
          {data.settings.warehouse} · Corte: {date(data.through)}
        </p>
        {(data.stale || data.hasReview) && (
          <p role="status">
            Saldo provisional: datos pendientes de actualizar o revisar.
          </p>
        )}
        {data.beverageHasReview && (
          <p role="status">
            Bebidas: saldo provisional por facturas Dispapeles pendientes de
            revisión.
          </p>
        )}
        <details className="mt-2">
          <summary className="cursor-pointer py-2">Cómo se calcula</summary>
          <p>
            Saldo = conteo inicial + recibido − vendido + ajustes posteriores al
            conteo. Vendido incluye consumo interno. Cantidades en unidades, no
            cajas. «—» indica datos insuficientes.
          </p>
        </details>
      </footer>
    </Card>
  );
}

export default function InventoryStock({ businessId }) {
  const result = useQuery(api.inventory.dashboard, { businessId, refresh: 0 });
  const [lastResult, setLastResult] = useState({
    businessId,
    data: undefined,
  });
  if (
    result !== undefined &&
    (lastResult.businessId !== businessId || lastResult.data !== result)
  )
    setLastResult({ businessId, data: result });
  const data =
    result ??
    (lastResult.businessId === businessId ? lastResult.data : undefined);
  if (!data) return <p role="status">Calculando inventario…</p>;
  return (
    <div className="grid gap-5">
      {data.stock && <StockTable data={data} />}
      {data.settings && !data.stock && (
        <Card className="cloud-card p-6!" role="status">
          <h3>Existencias pendientes de calcular</h3>
          <p>
            Aplica el conteo base y sincroniza Gmail y ventas para calcular el
            saldo.
          </p>
        </Card>
      )}
    </div>
  );
}
