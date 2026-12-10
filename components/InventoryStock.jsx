"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Card } from "./ui/card";
import { NativeSelect } from "./ui/native-select";
import { Boxes, PackagePlus, CircleAlert, PackageX } from "lucide-react";
import ProductSortHeader from "./ProductSortHeader";
import { sortProductRows } from "../lib/product-sort.mjs";
import { formatProductName } from "../lib/analytics-display.mjs";
import { matchDispapelesProduct } from "../lib/dispapeles-matching.mjs";

const number = (value) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(
        value,
      );
const money = (value) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("es-CO", {
        style: "currency",
        currency: "COP",
        maximumFractionDigits: 0,
      }).format(value);
const date = (value) =>
  value
    ? new Intl.DateTimeFormat("es-CO", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "America/Bogota",
      }).format(value)
    : "Sin sincronización";
function StockMetrics({ data }) {
  const products = data.stock?.products ?? [];
  const counted = products.filter((row) => row.available !== null);
  const current = !data.stale && !data.hasReview;
  const verified = products.filter((row) => row.reliable && current);
  const metrics = [
    [
      "Unidades estimadas",
      counted.length
        ? number(counted.reduce((sum, row) => sum + row.available, 0))
        : "—",
      `${counted.length} de ${products.length} productos con conteo.${current ? "" : " Datos pendientes de revisar."}`,
      Boxes,
    ],
    [
      "Productos agotados",
      verified.length
        ? number(verified.filter((row) => row.available === 0).length)
        : "—",
      `De ${verified.length} productos con saldo verificado.`,
      PackageX,
    ],
    [
      "Unidades por ingresar",
      data.stock
        ? number(products.reduce((sum, row) => sum + row.incoming, 0))
        : "—",
      "Entradas confirmadas después del corte.",
      PackagePlus,
    ],
    [
      "Productos por revisar",
      data.stock ? number(products.filter((row) => !row.reliable).length) : "—",
      "Sin conteo, con saldo negativo o con información incompleta.",
      CircleAlert,
    ],
  ];
  return (
    <section
      className="cloud-metrics restaurant-metrics"
      aria-label="Inventario de un vistazo"
    >
      {metrics.map(([label, value, note, Icon]) => (
        <Card className="cloud-metric" key={label}>
          <div className="cloud-metric-icon">
            <Icon aria-hidden="true" />
          </div>
          <span>{label}</span>
          <strong>{value}</strong>
          <small>{note}</small>
        </Card>
      ))}
    </section>
  );
}

function StockTable({ data }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState({ key: "name", direction: "asc" });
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
        daysRemaining: data.stale || data.hasReview ? null : row.daysRemaining,
        suggested: data.stale || data.hasReview ? null : row.suggested,
      })),
    sort,
  );
  const columns = [
    ["name", "Producto"],
    ["available", "Saldo actual"],
    ["initial", "Conteo inicial"],
    ["received", "Recibido"],
    ["sold", "Vendido / consumido"],
    ["adjustments", "Ajustes"],
    ["incoming", "Por ingresar"],
    ["daysRemaining", "Días restantes"],
    ["suggested", "Sugerido"],
  ];
  return (
    <Card
      className="cloud-card min-w-0 p-4! sm:p-6!"
      aria-label="Inventario por producto"
    >
      <h3>Inventario actual en {data.settings.warehouse}</h3>
      <p>Saldo estimado al {date(data.through)}.</p>
      {(data.stale || data.hasReview) && (
        <p role="status" className="mt-2 text-sm">
          Saldo provisional: hay datos pendientes de actualizar o revisar.
        </p>
      )}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer py-2">
          Cómo se calcula la reposición
        </summary>
        <p>
          Saldo = conteo base + entradas − ventas y consumo + ajustes
          posteriores. La reposición usa la demanda de los últimos 28 días para
          cubrir {data.settings.targetDays} días, menos saldo y entradas
          pendientes. Cantidades en unidades, no cajas.
        </p>
      </details>
      {!!data.stock.unmapped.length && (
        <p role="alert">
          Faltan {data.stock.unmapped.length} equivalencias. Completa los
          productos pendientes para obtener sugerencias.
        </p>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Label htmlFor="inventory-search">Buscar producto o código</Label>
          <Input
            id="inventory-search"
            type="search"
            className="h-11"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nombre o código"
          />
        </div>
        <div>
          <Label htmlFor="inventory-filter">Mostrar</Label>
          <NativeSelect
            id="inventory-filter"
            className="h-11"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="all">Todos los productos</option>
            <option value="counted">Con conteo registrado</option>
            <option value="positive">Con saldo positivo</option>
            <option value="empty">Saldo en cero</option>
            <option value="negative">Saldo negativo</option>
            <option value="uncounted">Sin conteo inicial</option>
            <option value="incoming">Con entradas pendientes</option>
          </NativeSelect>
        </div>
        <div>
          <Label htmlFor="inventory-sort">Ordenar por</Label>
          <NativeSelect
            id="inventory-sort"
            className="h-11"
            value={sort.key}
            onChange={(event) => setSort({ ...sort, key: event.target.value })}
          >
            {columns.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <Label htmlFor="inventory-direction">Orden</Label>
          <NativeSelect
            id="inventory-direction"
            className="h-11"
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
      </div>
      <div className="my-3 flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm">
          {rows.length} de {data.stock.products.length} productos.
        </p>
        {(search ||
          filter !== "all" ||
          sort.key !== "name" ||
          sort.direction !== "asc") && (
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => {
              setSearch("");
              setFilter("all");
              setSort({ key: "name", direction: "asc" });
            }}
          >
            Restablecer vista
          </Button>
        )}
      </div>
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
                Ver movimientos y reposición
              </summary>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[
                  [
                    "Fecha del conteo",
                    row.count ? date(row.count.at) : "Sin conteo",
                  ],
                  ["Ajustes", number(row.adjustments)],
                  ["Consumo interno", number(row.internal)],
                  ["Devuelto", number(row.returned)],
                  ["Por ingresar", number(row.incoming)],
                  ["Días restantes", number(row.daysRemaining)],
                  ["Sugerido", number(row.suggested)],
                  ["Costo compra", money(row.purchaseUnitCost)],
                  ["Costo Vendty", money(row.vendtyUnitCost)],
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
              <th scope="col" className="p-2">
                Costo compra / Vendty
              </th>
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
                <td className="p-2">{number(row.adjustments)}</td>
                <td className="p-2">{number(row.incoming)}</td>
                <td className="p-2">
                  {number(
                    data.stale || data.hasReview ? null : row.daysRemaining,
                  )}
                </td>
                <td className="p-2">
                  {number(data.stale || data.hasReview ? null : row.suggested)}
                </td>
                <td className="p-2">
                  <span className="inventory-cost">
                    <small>Compra</small>
                    {money(row.purchaseUnitCost)}
                  </span>
                  <span className="inventory-cost">
                    <small>Vendty</small>
                    {money(row.vendtyUnitCost)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>No hay productos que coincidan con los filtros.</p>}
      <p className="mt-3 text-sm">
        Costos sin envío ni impuestos. «—» indica datos insuficientes para
        calcular.
      </p>
    </Card>
  );
}

function BeverageMapping({ businessId, item, mapping, catalog }) {
  const save = useMutation(api.inventory.saveMapping);
  const suggested = matchDispapelesProduct(item, catalog);
  const [code, setCode] = useState(mapping?.components[0]?.code ?? suggested?.code ?? '');
  const [units, setUnits] = useState(String(mapping?.components[0]?.units ?? item.unitsPerPack));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await save({businessId, name:item.name, options:item.options, components:[{code, units:Number(units)}], revision:mapping?.revision ?? 0});
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="grid gap-3 rounded-lg border p-4">
      <div>
        <strong>{item.name}</strong>
        <p className="text-sm text-muted-foreground">Categoría B · {item.options}</p>
        <p className="text-sm">{mapping ? 'Producto relacionado' : 'Pendiente de relacionar'}</p>
      </div>
      <label className="grid gap-1">
        <span>Producto existente</span>
        <NativeSelect value={code} onChange={event => setCode(event.target.value)} required disabled={busy || !catalog.length}>
          <option value="">Selecciona un producto de categoría B</option>
          {catalog.map(product => <option key={product.code} value={product.code}>{product.name} · {product.code}</option>)}
        </NativeSelect>
      </label>
      <label className="grid gap-1">
        <span>Unidades de inventario por presentación comprada</span>
        <Input type="number" min="0.000001" max="100000000" step="0.000001" required value={units} onChange={event => setUnits(event.target.value)} disabled={busy} />
      </label>
      <Button type="submit" disabled={busy || !code}>{busy ? 'Guardando…' : 'Guardar relación'}</Button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function BeverageMappings({ businessId, data }) {
  const items = data.variants.filter(item => item.category === 'B');
  if (!items.length) return null;
  const catalog = [...new Map((data.beverageCatalog ?? []).map(product => [product.code, product])).values()];
  return (
    <Card className="cloud-card p-6!">
      <h2>Productos de facturas Dispapeles</h2>
      <p>Relaciona cada presentación con un producto existente de categoría B. Las cajas se convierten a unidades según su presentación. La entrada se registra en la fecha de emisión de la factura.</p>
      {!catalog.length && <p role="status">Configura la bodega e importa ventas con productos de categoría B para relacionarlos.</p>}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {items.map(item => {
          const mapping = data.mappings.find(row => row.key === item.key);
          return <BeverageMapping key={`${item.key}:${mapping?.revision ?? 0}`} businessId={businessId} item={item} mapping={mapping} catalog={catalog} />;
        })}
      </div>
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
      <StockMetrics data={data} />
      {data.beverageHasReview && <p role="status">Hay facturas Dispapeles por revisar. Los saldos de bebidas son provisionales hasta revisar esos correos.</p>}
      <BeverageMappings businessId={businessId} data={data} />
      {data.stock && <StockTable data={data} />}
      {data.settings && (
        <>
          {!data.stock && (
            <Card className="cloud-card p-6!" role="status">
              <h3>Existencias pendientes de calcular</h3>
              <p>
                Aplica el conteo base y sincroniza Gmail y ventas para calcular
                el saldo.
              </p>
            </Card>
          )}
          <Card className="cloud-card p-6!">
            <details>
              <summary className="cursor-pointer font-semibold">
                Últimos movimientos manuales
              </summary>
              {data.events.length ? (
                <ul className="mt-3 grid gap-2">
                  {data.events.map((row) => (
                    <li key={row._id}>
                      {date(row.at)} · {row.code} ·{" "}
                      {row.kind === "count" ? "Conteo" : "Ajuste"}:{" "}
                      {number(row.quantity)} · {row.reason}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Todavía no hay conteos ni ajustes.</p>
              )}
            </details>
          </Card>
        </>
      )}
    </div>
  );
}
