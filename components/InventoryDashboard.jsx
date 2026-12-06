"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import {
  formatMoney as money,
  formatNumber as number,
  formatQuantity,
  formatPercent as percent,
  formatDay,
} from "../lib/analytics-display.mjs";
import { validateInventoryRange } from "../lib/inventory-insights.mjs";

const units = (value) => number(BigInt(value));
const projectedUnits = (value) => {
  const scaled = BigInt(value);
  return formatQuantity(
    `${scaled / 1000000n}.${String(scaled % 1000000n).padStart(6, "0")}`,
  );
};
const variant = (product) =>
  `${product.name}${product.options ? ` · ${product.options}` : ""}`;
const at = (value) =>
  `${formatDay(value.slice(0, 10))} · ${value.slice(11, 16)}`;

function PurchaseTrend({ weeks }) {
  const [mode, setMode] = useState("total");
  const maximum = weeks.reduce(
    (max, week) => (BigInt(week[mode]) > max ? BigInt(week[mode]) : max),
    1n,
  );
  return (
    <Card className="cloud-card p-6!">
      <div className="cloud-section-title">
        <div>
          <h2>Compras registradas por semana</h2>
          <p>
            Las semanas sin correos importados no confirman ausencia de compras.
          </p>
        </div>
        <div
          role="group"
          aria-label="Medida del gráfico"
          className="flex gap-2"
        >
          <Button
            variant={mode === "total" ? "default" : "outline"}
            aria-pressed={mode === "total"}
            onClick={() => setMode("total")}
          >
            Valor
          </Button>
          <Button
            variant={mode === "quantity" ? "default" : "outline"}
            aria-pressed={mode === "quantity"}
            onClick={() => setMode("quantity")}
          >
            Unidades
          </Button>
        </div>
      </div>
      <ul
        className="max-h-96 space-y-3 overflow-y-auto"
        aria-label={
          mode === "total"
            ? "Valor de compras por semana"
            : "Unidades compradas por semana"
        }
      >
        {weeks.map((week) => (
          <li
            key={week.start}
            className="grid grid-cols-1 gap-2 sm:grid-cols-[11rem_1fr_10rem] sm:items-center"
          >
            <span className="text-sm">
              {formatDay(week.from)} – {formatDay(week.to)}
            </span>
            <span
              className="h-3 overflow-hidden rounded bg-muted"
              aria-hidden="true"
            >
              <span
                className="block h-full rounded bg-primary"
                style={{
                  width: `${Number((BigInt(week[mode]) * 10000n) / maximum) / 100}%`,
                }}
              />
            </span>
            <span className="text-sm sm:text-right">
              {week.orderCount
                ? mode === "total"
                  ? money(week.total)
                  : `${units(week.quantity)} unidades`
                : "Sin registros"}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function PurchaseProducts({ products }) {
  const [search, setSearch] = useState(""),
    [limit, setLimit] = useState(25);
  const filtered = products.filter((product) =>
    variant(product)
      .toLocaleLowerCase("es-CO")
      .includes(search.toLocaleLowerCase("es-CO")),
  );
  return (
    <Card className="cloud-card p-6!">
      <div className="cloud-section-title">
        <div>
          <h2>Dónde se concentra la compra</h2>
          <p>
            Ordenado por valor de productos, sin repartir envío ni impuestos. El
            costo promedio se pondera por cantidad.
          </p>
        </div>
      </div>
      <Label htmlFor="purchase-product-search">Buscar producto u opción</Label>
      <Input
        id="purchase-product-search"
        className="my-3 max-w-md"
        type="search"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setLimit(25);
        }}
      />
      <Table>
        <TableHeader>
          <TableRow>
            {[
              "Producto / opción",
              "Unidades",
              "Valor de productos",
              "Participación",
              "Costo promedio",
              "Último costo",
              "Cambio de costo",
            ].map((label) => (
              <TableHead scope="col" key={label}>
                {label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.slice(0, limit).map((product) => (
            <TableRow key={product.key}>
              <TableCell>
                <strong>{variant(product)}</strong>
                <span className="block text-xs text-muted-foreground">
                  {number(product.orderCount)} pedidos
                </span>
              </TableCell>
              <TableCell>{units(product.quantity)}</TableCell>
              <TableCell>{money(product.spend)}</TableCell>
              <TableCell>{percent(product.share)}</TableCell>
              <TableCell>{money(product.unitCost)}</TableCell>
              <TableCell>
                {money(product.latestCost)}
                <span className="block text-xs text-muted-foreground">
                  {at(product.latestAt)}
                </span>
              </TableCell>
              <TableCell>
                {product.costChange === null ? (
                  "Sin comparación"
                ) : (
                  <>
                    <span
                      className={
                        product.costChange > 0
                          ? "cloud-loss"
                          : product.costChange < 0
                            ? "cloud-gain"
                            : ""
                      }
                    >
                      {product.costChange > 0 ? "+" : ""}
                      {percent(product.costChange)}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Antes: {money(product.previousCost)} ·{" "}
                      {at(product.previousAt)}
                    </span>
                  </>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!filtered.length && (
        <p className="mt-4" role="status">
          No hay productos con esa búsqueda.
        </p>
      )}
      {filtered.length > limit && (
        <Button
          className="mt-4"
          variant="outline"
          onClick={() => setLimit(limit + 25)}
        >
          Ver más productos
        </Button>
      )}
      <p className="mt-4 text-sm text-muted-foreground">
        Cada opción se mantiene separada. El cambio compara las dos últimas
        confirmaciones con fechas u horas distintas; las líneas del mismo
        momento se agrupan por cantidad.
      </p>
    </Card>
  );
}

function PurchaseAssociations({ data }) {
  return (
    <Card className="cloud-card p-6!">
      <h2>Productos que repones juntos</h2>
      <p className="mb-4">
        Patrones dentro de los pedidos registrados. Cada producto cuenta una vez
        por pedido.
      </p>
      {data.orderCount < 10 ? (
        <p>
          Se necesitan al menos 10 pedidos recibidos en el período para comparar
          patrones. Hay {number(data.orderCount)}.
        </p>
      ) : !data.associations.length ? (
        <p>
          No hay parejas con al menos 3 pedidos conjuntos y una frecuencia
          superior a la esperada por la presencia habitual de cada producto.
        </p>
      ) : (
        <ul className="space-y-4">
          {data.associations.map((pair) => (
            <li key={pair.key} className="rounded-lg border p-4">
              <h3>
                {variant(pair.a)} + {variant(pair.b)}
              </h3>
              <p>
                Juntos en{" "}
                <strong>
                  {pair.count} de {data.orderCount}
                </strong>{" "}
                pedidos ({percent(pair.support)}).
              </p>
              <p>
                De los {pair.a.count} pedidos con {variant(pair.a)},{" "}
                {pair.count} también incluyen {variant(pair.b)} (
                {percent(pair.aToB)}). En sentido inverso: {pair.count} de{" "}
                {pair.b.count} ({percent(pair.bToA)}).
              </p>
              <p>
                <strong>{number(pair.lift)}×</strong> la frecuencia conjunta
                esperada según la presencia de cada producto por separado.
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-sm text-muted-foreground">
        Se comparan hasta {data.associationProductLimit} variantes recurrentes
        de mayor gasto y se muestran hasta 10 parejas. Los mínimos de 10 pedidos
        y 3 coincidencias son filtros de presentación, no pruebas de
        significancia. Estos patrones no indican causalidad ni preferencias de
        los clientes.
      </p>
    </Card>
  );
}

function PurchaseForecast({ data }) {
  const forecast = data.forecast;
  return (
    <Card className="cloud-card p-6!">
      <h2>Próximo pedido registrado</h2>
      <p className="mb-4">
        Estimación provisional de su tamaño y valor, condicionada a que se
        registre otro pedido.
      </p>
      {!forecast ? (
        <p>
          Se necesitan 13 pedidos recibidos para contrastar la proyección con el
          último pedido. Hay {number(data.orderCount)} en el período.
        </p>
      ) : (
        <>
          <p className="mb-4">
            Base: {number(forecast.orderCount)} pedidos seleccionados, hasta{" "}
            {at(forecast.latestAt)}.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {[
              ["Unidades de compra", forecast.quantity, projectedUnits],
              ["Valor total", forecast.total, money],
            ].map(([label, projection, format]) => (
              <div key={label} className="rounded-lg border p-4">
                <h3>{label}</h3>
                <strong className="text-2xl">{format(projection.point)}</strong>
                <p>
                  Método:{" "}
                  {projection.method === "recentMean"
                    ? "promedio de los últimos 5 pedidos"
                    : "valor del último pedido"}
                  .
                </p>
                <p>
                  Escenarios según errores históricos: {format(projection.low)}{" "}
                  a {format(projection.high)}.
                </p>
                <p>
                  Error absoluto promedio: {format(projection.mae)} en{" "}
                  {number(projection.evaluationCount)} pruebas históricas.
                  Referencia del último pedido: {format(projection.baselineMae)}
                  .
                </p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Cada prueba usa únicamente pedidos anteriores. Se conserva el
            promedio de 5 pedidos solo si reduce el error frente al último
            pedido. La selección del método usa esas mismas pruebas: el error
            mostrado no garantiza precisión futura. Los escenarios no son
            intervalos de confianza; incluso un historial constante puede
            cambiar.
          </p>
        </>
      )}
      <p className="mt-4 text-sm text-muted-foreground">
        No estima la fecha del próximo pedido, demanda de ventas, existencias ni
        cuánto debes reponer. Las unidades conservan la presentación del
        proveedor, incluidas las cajas.
      </p>
    </Card>
  );
}

export default function InventoryDashboard({ businessId }) {
  const [selection, setSelection] = useState({}),
    [draft, setDraft] = useState(null),
    [error, setError] = useState("");
  const result = useQuery(api.inventoryPurchases.dashboard, {
    businessId,
    ...selection,
  });
  const dates = draft ?? { from: result?.from ?? "", to: result?.to ?? "" };
  const data = result?.data;
  function apply(event) {
    event.preventDefault();
    try {
      validateInventoryRange(dates.from, dates.to);
      setSelection({ ...dates });
      setError("");
    } catch (failure) {
      setError(failure.message);
    }
  }
  return (
    <section
      aria-label="Métricas de compras de inventario"
      className="space-y-4"
    >
      <Card className="cloud-card p-6!">
        <h2>Qué estás comprando para vender</h2>
        <p>
          Pedidos recibidos de Sabrositas, según los correos importados. Las
          métricas usan la fecha de confirmación del proveedor y no modifican
          las ventas de Vendty.
        </p>
        <form onSubmit={apply} className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="inventory-from">Desde</Label>
            <Input
              id="inventory-from"
              type="date"
              required
              value={dates.from}
              onChange={(event) =>
                setDraft({ ...dates, from: event.target.value })
              }
            />
          </div>
          <div>
            <Label htmlFor="inventory-to">Hasta</Label>
            <Input
              id="inventory-to"
              type="date"
              required
              value={dates.to}
              onChange={(event) =>
                setDraft({ ...dates, to: event.target.value })
              }
            />
          </div>
          <Button type="submit" disabled={!result}>
            Aplicar fechas
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSelection({});
              setDraft(null);
              setError("");
            }}
          >
            Últimos 90 días registrados
          </Button>
        </form>
        {error && (
          <p role="alert" className="mt-3">
            {error}
          </p>
        )}
        {result && (
          <p className="mt-3 text-sm text-muted-foreground">
            Período consultado: {formatDay(result.from)} –{" "}
            {formatDay(result.to)}. Unidades de compra según presentación; una
            caja no se convierte en arepas individuales.
          </p>
        )}
        {result?.hasReview && (
          <p className="mt-3" role="status">
            Hay correos pendientes de revisión. Se excluyen de las métricas;
            consúltalos en Pedidos individuales.
          </p>
        )}
      </Card>
      {!result ? (
        <p role="status">Calculando compras, patrones y proyecciones…</p>
      ) : result.error ? (
        <Card className="cloud-card p-6!" role="alert">
          {result.error}
        </Card>
      ) : !data.orderCount ? (
        <Card className="cloud-card p-6!">
          <h2>Sin pedidos recibidos en este período</h2>
          <p>Amplía las fechas o busca nuevos correos desde Conexiones.</p>
        </Card>
      ) : (
        <>
          <div className="cloud-metrics" aria-label="Resultados del período">
            {[
              [
                "Valor total comprado",
                money(data.total),
                "Incluye envío e impuestos del pedido.",
              ],
              [
                "Unidades de compra",
                units(data.quantity),
                "Presentaciones informadas por el proveedor.",
              ],
              [
                "Pedidos recibidos",
                number(data.orderCount),
                "Todo el período, no solo la página de pedidos.",
              ],
              [
                "Productos / opciones",
                number(data.productCount),
                "Cada combinación se mantiene separada.",
              ],
            ].map(([label, value, note]) => (
              <Card className="cloud-metric" key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
                <small>{note}</small>
              </Card>
            ))}
          </div>
          <Card className="cloud-card p-6!">
            <dl className="cloud-details">
              <div>
                <dt>Promedio por pedido</dt>
                <dd>{money(data.average)}</dd>
              </div>
              <div>
                <dt>Mediana por pedido</dt>
                <dd>{money(data.median)}</dd>
              </div>
              <div>
                <dt>Concentración en los 5 principales</dt>
                <dd>{percent(data.topFiveShare)} del valor de productos</dd>
              </div>
              <div>
                <dt>Envío / impuestos</dt>
                <dd>
                  {money(data.shipping)} / {money(data.tax)}
                </dd>
              </div>
            </dl>
          </Card>
          <PurchaseTrend weeks={data.weeks} />
          <PurchaseProducts products={data.products} />
          <PurchaseAssociations data={data} />
          <PurchaseForecast data={data} />
        </>
      )}
    </section>
  );
}
