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
const today = () =>
  new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);

function Settings({ businessId, data, perform, busy }) {
  const configure = useMutation(api.inventory.configure);
  const [warehouse, setWarehouse] = useState(
    data.settings?.warehouse ?? data.warehouses[0] ?? "",
  );
  const [days, setDays] = useState(data.settings?.targetDays ?? 3);
  const [enabled, setEnabled] = useState(data.settings?.enabled ?? true);
  return (
    <Card className="cloud-card p-6!">
      <h3>Configuración de inventario</h3>
      <p>
        Los pedidos ingresan completos el día siguiente a su confirmación, a las
        3:00 p. m. de Bogotá. La bodega de recepción se fija al guardar.
      </p>
      <form
        className="mt-4 grid gap-4 sm:grid-cols-3"
        onSubmit={(event) => {
          event.preventDefault();
          perform(
            () =>
              configure({
                businessId,
                warehouse,
                targetDays: Number(days),
                enabled,
              }),
            "Configuración guardada.",
          );
        }}
      >
        <div>
          <Label htmlFor="stock-warehouse">Bodega de recepción</Label>
          <Input
            id="stock-warehouse"
            list="stock-warehouses"
            value={warehouse}
            onChange={(event) => setWarehouse(event.target.value)}
            required
            disabled={!!data.settings}
          />
          <datalist id="stock-warehouses">
            {data.warehouses.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        </div>
        <div>
          <Label htmlFor="stock-days">Días de demanda a cubrir</Label>
          <Input
            id="stock-days"
            type="number"
            min="2"
            max="90"
            value={days}
            onChange={(event) => setDays(event.target.value)}
            required
          />
        </div>
        <div>
          <Label htmlFor="stock-auto">Sincronización de Gmail y Vendty</Label>
          <NativeSelect
            id="stock-auto"
            value={enabled ? "yes" : "no"}
            onChange={(event) => setEnabled(event.target.value === "yes")}
          >
            <option value="yes">Automática cada hora</option>
            <option value="no">Solo manual para inventario</option>
          </NativeSelect>
        </div>
        <Button disabled={busy} type="submit">
          Guardar configuración
        </Button>
      </form>
      <p className="mt-3 text-sm">
        La sincronización usa tus conexiones existentes. Las programaciones
        configuradas en Conexiones continúan funcionando.
      </p>
    </Card>
  );
}

function MappingEditor({ businessId, variant, mapping, perform, busy }) {
  const save = useMutation(api.inventory.saveMapping);
  const [components, setComponents] = useState(
    mapping?.components ?? [{ code: "", units: 1 }],
  );
  const change = (index, field, value) =>
    setComponents((rows) =>
      rows.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
  return (
    <form
      className="mt-4 grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        perform(
          () =>
            save({
              businessId,
              name: variant.name,
              options: variant.options,
              components: components.map((row) => ({
                code: row.code.trim(),
                units: Number(row.units),
              })),
              revision: mapping?.revision ?? 0,
            }),
          "Equivalencia guardada. Los saldos se recalcularon.",
        );
      }}
    >
      {components.map((row, index) => (
        <div key={index} className="grid items-end gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor={`map-code-${index}`}>Código Vendty</Label>
            <Input
              id={`map-code-${index}`}
              list="stock-catalog"
              value={row.code}
              onChange={(event) => change(index, "code", event.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor={`map-units-${index}`}>
              Unidades por unidad comprada
            </Label>
            <Input
              id={`map-units-${index}`}
              type="number"
              step="0.000001"
              min="0.000001"
              value={row.units}
              onChange={(event) => change(index, "units", event.target.value)}
              required
            />
          </div>
          {components.length > 1 && (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setComponents((rows) => rows.filter((_, i) => i !== index))
              }
            >
              Quitar componente {index + 1}
            </Button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setComponents((rows) => [...rows, { code: "", units: 1 }])
          }
          disabled={components.length >= 30}
        >
          Añadir componente de caja o combo
        </Button>
        <Button type="submit" disabled={busy}>
          Guardar equivalencia
        </Button>
      </div>
    </form>
  );
}

function Mappings({ businessId, data, perform, busy }) {
  const [selected, setSelected] = useState("");
  const variant = data.variants.find((row) => row.key === selected);
  const mapping = data.mappings.find((row) => row.key === selected);
  return (
    <Card className="cloud-card p-6!">
      <h3>Equivalencias de productos</h3>
      <p>
        Relaciona cada producto del correo con sus códigos de venta. Una caja
        puede ingresar varias unidades o varios productos. Cambiar una
        equivalencia recalcula todo el historial.
      </p>
      <Label htmlFor="stock-variant">Producto y opción del proveedor</Label>
      <NativeSelect
        id="stock-variant"
        value={selected}
        onChange={(event) => setSelected(event.target.value)}
      >
        <option value="">Seleccionar producto</option>
        {data.variants.map((row) => (
          <option key={row.key} value={row.key}>
            {data.mappings.some((mapping) => mapping.key === row.key)
              ? "✓ "
              : "Pendiente: "}
            {row.name} · {row.options || "Sin opción"}
          </option>
        ))}
      </NativeSelect>
      {variant && (
        <MappingEditor
          key={`${selected}:${mapping?.revision ?? 0}`}
          {...{ businessId, variant, mapping, perform, busy }}
        />
      )}
    </Card>
  );
}

function EventForm({ businessId, perform, busy }) {
  const record = useMutation(api.inventory.recordEvent);
  const [kind, setKind] = useState("count");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  return (
    <Card className="cloud-card p-6!">
      <h3>Conteos y ajustes</h3>
      <p>
        Registra el conteo al inicio del día, antes de las ventas y entregas. Un
        nuevo conteo reemplaza el saldo de partida desde esa fecha. Los ajustes
        se suman o restan desde el inicio del día indicado.
      </p>
      <form
        className="mt-4 grid gap-4 sm:grid-cols-3"
        onChange={() => setRequestId(crypto.randomUUID())}
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget,
            fields = new FormData(form);
          const ok = await perform(
            () =>
              record({
                businessId,
                code: String(fields.get("code")).trim(),
                kind,
                quantity: Number(fields.get("quantity")),
                day: String(fields.get("day")),
                reason: String(fields.get("reason")),
                requestId,
              }),
            "Movimiento registrado.",
          );
          if (ok) {
            form.reset();
            setKind("count");
            setRequestId(crypto.randomUUID());
          }
        }}
      >
        <div>
          <Label htmlFor="event-code">Código Vendty</Label>
          <Input id="event-code" name="code" list="stock-catalog" required />
        </div>
        <div>
          <Label htmlFor="event-kind">Movimiento</Label>
          <NativeSelect
            id="event-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="count">Conteo físico / saldo inicial</option>
            <option value="adjustment">Ajuste de unidades (+ / −)</option>
          </NativeSelect>
        </div>
        <div>
          <Label htmlFor="event-quantity">Unidades</Label>
          <Input
            id="event-quantity"
            name="quantity"
            type="number"
            step="0.000001"
            min={kind === "count" ? "0" : undefined}
            required
          />
        </div>
        <div>
          <Label htmlFor="event-day">Fecha, al inicio del día</Label>
          <Input
            id="event-day"
            name="day"
            type="date"
            defaultValue={today()}
            max={today()}
            required
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="event-reason">
            Motivo (conteo, merma, devolución recuperable…)
          </Label>
          <Input id="event-reason" name="reason" maxLength={500} required />
        </div>
        <Button type="submit" disabled={busy}>
          Registrar movimiento
        </Button>
      </form>
      <p className="mt-3 text-sm">
        Las ventas incluyen consumo interno. Las devoluciones no reponen
        unidades automáticamente; registra un ajuste positivo solo cuando
        vuelvan a estar disponibles.
      </p>
    </Card>
  );
}

function OpeningInventory({ businessId, perform, busy }) {
  const rows = useQuery(api.inventory.openingPreview, { businessId });
  const apply = useMutation(api.inventory.applyOpeningInventory);
  const matched = rows?.filter((row) => row.product) ?? [];
  const ambiguous = rows?.filter((row) => row.status === "ambiguous") ?? [];
  return (
    <Card className="cloud-card p-6!">
      <h3>Conteo base · viernes 4 de diciembre de 2026</h3>
      <p>
        Tu conteo al cierre del viernes está precargado. Los movimientos se
        cuentan desde el sábado 5 de diciembre a las 00:00 de Bogotá. Solo se
        incluyen productos con una coincidencia única en los reportes de la
        bodega. El saldo suma compras recibidas y ajustes, y descuenta ventas
        desde el conteo.
      </p>
      {!rows ? (
        <p role="status">Buscando productos en los reportes…</p>
      ) : (
        <>
          <p className="mt-3">
            {matched.length} productos encontrados ·{" "}
            {rows.filter((row) => row.status === "missing").length} omitidos por
            no aparecer en los reportes.
          </p>
          {!!ambiguous.length && (
            <p role="alert">
              Sin asignar por tener varios códigos:{" "}
              {ambiguous.map((row) => row.name).join(", ")}. Registra estos
              conteos por código en Conteos y ajustes.
            </p>
          )}
          {!!matched.length && (
            <details className="mt-3">
              <summary className="cursor-pointer">
                Ver cantidades iniciales
              </summary>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {matched.map((row) => (
                  <li key={row.product.code}>
                    {formatProductName(row.product.name)} ({row.product.code}):{" "}
                    {number(row.quantity)}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <form
            className="mt-4 flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              perform(
                () => apply({ businessId }),
                "Conteo base guardado. Las existencias se recalculan automáticamente.",
              );
            }}
          >
            <Button type="submit" disabled={busy || !matched.length}>
              Aplicar conteo base
            </Button>
          </form>
          <p className="mt-3 text-sm">
            Aplicarlo de nuevo no duplica el conteo. Los conteos posteriores
            conservan prioridad.
          </p>
        </>
      )}
    </Card>
  );
}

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
      `${counted.length} de ${products.length} productos con conteo. ${current ? "Según los movimientos importados." : "Datos pendientes de actualizar o revisar."}`,
      Boxes,
    ],
    [
      "Productos agotados",
      verified.length
        ? number(verified.filter((row) => row.available === 0).length)
        : "—",
      `Entre ${verified.length} productos con saldo verificado y actualizado.`,
      PackageX,
    ],
    [
      "Unidades por ingresar",
      data.stock
        ? number(products.reduce((sum, row) => sum + row.incoming, 0))
        : "—",
      "Compras con equivalencia cuya entrada es posterior al corte.",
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
      <p>
        Conteo inicial + recibido − vendido / consumido + ajustes = saldo
        estimado al {date(data.through)}.
      </p>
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
          Entradas y salidas desde el último conteo. Reposición: demanda diaria
          de los últimos 28 días hasta el corte, con cobertura verificada ×{" "}
          {data.settings.targetDays} días, menos saldo y entradas pendientes.
          Las unidades sugeridas son unidades Vendty, no cajas.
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
          {rows.length} de {data.stock.products.length} productos. Las tarjetas
          resumen no cambian con los filtros.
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
        Costos de producto sin repartir envío ni impuestos. Las cajas con varios
        productos no reciben un costo unitario arbitrario. Una sugerencia vacía
        requiere cobertura de ventas, conteo, equivalencias y datos recientes.
      </p>
    </Card>
  );
}

export default function InventoryStock({ businessId }) {
  const result = useQuery(api.inventory.dashboard, { businessId, refresh: 0 });
  const [lastResult, setLastResult] = useState({
    businessId,
    data: undefined,
    receivedAt: null,
  });
  if (
    result !== undefined &&
    (lastResult.businessId !== businessId || lastResult.data !== result)
  )
    setLastResult({ businessId, data: result, receivedAt: Date.now() });
  const data =
    result ??
    (lastResult.businessId === businessId ? lastResult.data : undefined);
  const sync = useMutation(api.inventory.sync);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const perform = async (operation, success) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      setNotice(success);
      return true;
    } catch (error) {
      setError(error.message || "No se pudo guardar.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!data) return <p role="status">Calculando inventario…</p>;
  return (
    <div className="grid gap-5">
      <StockMetrics data={data} />
      {data.stock && <StockTable data={data} />}
      <Card className="cloud-card p-6!">
        <h2>Existencias y reposición</h2>
        {lastResult.receivedAt && (
          <p className="text-sm text-muted-foreground">
            Última actualización recibida:{" "}
            <time dateTime={new Date(lastResult.receivedAt).toISOString()}>
              {date(lastResult.receivedAt)}
            </time>{" "}
            · Bogotá. Los datos se actualizan en vivo.
          </p>
        )}
        <p>
          Saldo estimado hasta {date(data.through)}.{" "}
          {data.purchasesPending
            ? "Compras en sincronización: saldo provisional con los pedidos importados hasta ahora."
            : "Se usan las horas completas cubiertas por ambas fuentes."}
        </p>
        <p>
          Gmail: {date(data.gmail?.lastSyncAt)} ·{" "}
          {data.gmail?.status ?? "Sin conectar"}. Vendty:{" "}
          {data.vendty?.status ?? "Sin conectar"}.
        </p>
        {data.stale && (
          <p role="status" className="mt-2">
            Datos pendientes de actualizar. Los saldos no representan
            existencias en tiempo real.
          </p>
        )}
        {data.gmail?.error && <p role="alert">{data.gmail.error}</p>}
        {data.vendty?.error && <p role="alert">{data.vendty.error}</p>}
        {data.hasReview && (
          <p role="alert">
            Hay correos por revisar en Compras por pedido. Se excluyen de los
            saldos y se suspenden las sugerencias.
          </p>
        )}
        {data.settings && (
          <Button
            className="mt-3"
            disabled={busy}
            onClick={() =>
              perform(async () => {
                const status = await sync({ businessId });
                if (status === "missing")
                  throw Error(
                    "Gmail solicitado. Conecta Vendty para actualizar las ventas.",
                  );
                if (status === "blocked")
                  throw Error(
                    "Gmail solicitado. Revisa la importación bloqueada en Conexiones o Reportes.",
                  );
              }, "Sincronización solicitada. Los saldos se actualizarán cuando termine la importación.")
            }
          >
            Sincronizar Gmail y ventas
          </Button>
        )}
      </Card>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <datalist id="stock-catalog">
        {data.catalog.map((row) => (
          <option key={row.code} value={row.code}>
            {formatProductName(row.name)}
          </option>
        ))}
      </datalist>
      {!data.settings && <Settings {...{ businessId, data, perform, busy }} />}
      {data.settings && (
        <>
          {!data.stock && (
            <Card className="cloud-card p-6!" role="status">
              <h3>Existencias pendientes de calcular</h3>
              <p>
                Aplica el conteo base y sincroniza Gmail y ventas. El saldo
                aparecerá cuando ambas fuentes tengan una fecha de corte.
              </p>
            </Card>
          )}
          <details
            className="space-y-4"
            open={!data.stock?.products.some((row) => row.count)}
          >
            <summary className="cursor-pointer rounded-lg border p-4 font-semibold">
              Configurar inventario, conteos y equivalencias
            </summary>
            <Settings
              key={data.settings._id}
              {...{ businessId, data, perform, busy }}
            />
            <OpeningInventory {...{ businessId, perform, busy }} />
            <Mappings {...{ businessId, data, perform, busy }} />
            <EventForm {...{ businessId, perform, busy }} />
          </details>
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
