"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import { Activity, useState } from "react";
import InventoryDashboard from "./InventoryDashboard.jsx";
import InventoryStock from "./InventoryStock.jsx";
import InventoryComparison from "./InventoryComparison.jsx";
import InventoryForecast from "./InventoryForecast.jsx";
import DateRangePicker from "./DateRangePicker.jsx";
import { validateInventoryRange } from "../lib/inventory-insights.mjs";
import { api } from "../convex/_generated/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ReceiptText, Wallet, Boxes, ShoppingBag } from "lucide-react";
import {
  formatMoney,
  formatDay,
  formatQuantity,
} from "../lib/analytics-display.mjs";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";

const money = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  minimumFractionDigits: 2,
});
const amount = (cents) => money.format(cents / 100);

function InventoryOrderList({ businessId }) {
  const [selection, setSelection] = useState({});
  const [error, setError] = useState("");
  const summary = useQuery(api.inventoryPurchases.dashboard, { businessId, ...selection });
  const dates = { from: selection.from ?? summary?.from, to: selection.to ?? summary?.to };
  const { results, status, loadMore } = usePaginatedQuery(
    api.inventoryPurchases.list,
    dates.from && dates.to ? { businessId, ...dates } : "skip",
    { initialNumItems: 20 },
  );
  function apply(dates) {
    try {
      validateInventoryRange(dates.from, dates.to);
      setSelection(dates);
      setError("");
    } catch (failure) {
      setError(failure.message);
    }
  }
  return (
    <div className="space-y-4">
      <section className="summary-controls" aria-label="Período de compras por pedido">
        <div className="summary-controls-main">
          <DateRangePicker
            from={dates.from}
            to={dates.to}
            firstDay={summary?.firstDay}
            lastDay={summary?.lastDay}
            annualPresets
            disabled={!summary}
            onChange={apply}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSelection({});
              setError("");
            }}
          >
            Últimos 90 días registrados
          </Button>
        </div>
        {error && <p role="alert">{error}</p>}
      </section>
      <section
        className="cloud-metrics restaurant-metrics"
        aria-label="Resumen de compras"
      >
        {[
          [
            "Valor comprado",
            summary?.data ? formatMoney(summary.data.total) : "—",
            "Incluye envío e impuestos.",
            Wallet,
          ],
          [
            "Pedidos registrados",
            summary?.data ? formatQuantity(summary.data.orderCount) : "—",
            "Pedidos válidos del período.",
            ReceiptText,
          ],
          [
            "Unidades compradas",
            summary?.data ? formatQuantity(summary.data.quantity) : "—",
            "Presentaciones del proveedor; pueden ser cajas.",
            ShoppingBag,
          ],
          [
            "Productos / opciones",
            summary?.data ? formatQuantity(summary.data.productCount) : "—",
            "Combinaciones distintas compradas.",
            Boxes,
          ],
        ].map(([label, value, note, Icon]) => (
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
      {summary ? (
        <p className="text-sm text-muted-foreground">
          Período consultado: {formatDay(summary.from)}{" "}
          – {formatDay(summary.to)}.
        </p>
      ) : (
        <p role="status">Calculando resumen de compras…</p>
      )}
      {summary?.error && <p role="alert">{summary.error}</p>}
      {summary?.hasReview && (
        <p role="status">
          Hay pedidos por revisar; no se incluyen en las métricas ni en las
          entradas de inventario.
          Los correos sin fecha de confirmación quedan fuera del período.
        </p>
      )}
      <Card className="cloud-card p-6!">
        <h2>Pedidos recibidos</h2>
        <p>Por fecha de confirmación del proveedor, del más reciente al más antiguo.</p>
      </Card>
      {status === "LoadingFirstPage" ? (
        <p role="status">Consultando compras de inventario…</p>
      ) : results.length === 0 ? (
        <Card className="cloud-card p-6!">
          <h2>No hay compras de inventario en este período</h2>
          <p>Amplía las fechas o busca correos desde Conexiones.</p>
        </Card>
      ) : (
        results.map((purchase) => (
          <Card key={purchase._id} className="cloud-card p-6!">
            <div className="flex flex-wrap items-center gap-2">
              <strong>Pedido n°{purchase.orderNumber}</strong>{" "}
              <Badge variant="secondary">
                {purchase.status === "received"
                  ? "Confirmado por correo"
                  : "Requiere revisión"}
              </Badge>
              {purchase.order && (
                <span>
                  {" "}
                  · {purchase.order.confirmedAt
                    .replace("T", " ")
                    .slice(0, 16)}{" "}
                  · {purchase.order.quantity} unidades ·{" "}
                  {amount(purchase.order.totalCents)}
                </span>
              )}
            </div>
            {purchase.status === "review" && (
              <p className="mt-2" role="alert">
                Pendiente de revisión. Este pedido no suma inventario.
              </p>
            )}
            {purchase.order && (
              <ul
                className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
                aria-label={`Productos del pedido ${purchase.orderNumber}`}
              >
                {purchase.order.items.map((item, index) => (
                  <li
                    key={index}
                    className="flex items-start justify-between gap-3 rounded-lg border p-3"
                  >
                    <span>
                      {item.name}
                      {item.category && <Badge variant="secondary" className="ml-2">Categoría {item.category}</Badge>}
                      {item.options && (
                        <small className="block text-muted-foreground">
                          {item.options}
                        </small>
                      )}
                    </span>
                    <strong className="whitespace-nowrap">
                      × {formatQuantity(item.quantity)}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
            <details className="mt-4">
              <summary className="cursor-pointer font-medium">
                Ver detalle
              </summary>
              <div className="mt-4 space-y-4">
                {purchase.error && (
                  <p role="alert">
                    {purchase.error} Este correo no suma inventario recibido.
                  </p>
                )}
                {purchase.order && (
                  <>
                    <dl className="cloud-details">
                      <div>
                        <dt>Destinatario</dt>
                        <dd>{purchase.order.customer}</dd>
                      </div>
                      <div>
                        <dt>Método de pago</dt>
                        <dd>{purchase.order.paymentMethod}</dd>
                      </div>
                      <div>
                        <dt>Método de envío</dt>
                        <dd>{purchase.order.shippingMethod}</dd>
                      </div>
                    </dl>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {[
                            "Producto",
                            "Opciones",
                            "Cantidad",
                            "Costo unitario",
                            "Total",
                          ].map((label) => (
                            <TableHead key={label} scope="col">
                              {label}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {purchase.order.items.map((item, index) => (
                          <TableRow key={index}>
                            <TableCell>{item.name}</TableCell>
                            <TableCell>{item.options || "—"}</TableCell>
                            <TableCell>{item.quantity}</TableCell>
                            <TableCell>{amount(item.unitPriceCents)}</TableCell>
                            <TableCell>{amount(item.totalCents)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <dl className="cloud-details">
                      <div>
                        <dt>Total parcial</dt>
                        <dd>{amount(purchase.order.subtotalCents)}</dd>
                      </div>
                      {!!purchase.order.roundingCents && <div><dt>Redondeo del PDF incluido en el total parcial</dt><dd>{amount(purchase.order.roundingCents)}</dd></div>}
                      <div>
                        <dt>Envío</dt>
                        <dd>{amount(purchase.order.shippingCents)}</dd>
                      </div>
                      <div>
                        <dt>Impuesto</dt>
                        <dd>{amount(purchase.order.taxCents)}</dd>
                      </div>
                      <div>
                        <dt>Total</dt>
                        <dd>{amount(purchase.order.totalCents)}</dd>
                      </div>
                    </dl>
                  </>
                )}
                <p>Correo conectado: {purchase.mailbox}</p>
                <a
                  className="cloud-link"
                  href={`https://mail.google.com/mail/u/?authuser=${encodeURIComponent(purchase.mailbox)}#all/${encodeURIComponent(purchase.messageId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Ver correo original
                </a>
              </div>
            </details>
          </Card>
        ))
      )}
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <Button
          variant="outline"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(20)}
        >
          {status === "LoadingMore" ? "Cargando…" : "Ver más pedidos"}
        </Button>
      )}
    </div>
  );
}

export default function InventoryPurchases({ businessId }) {
  const [view, setView] = useState("stock");
  return (
    <>
      <div
        className="mb-4 flex flex-wrap gap-2"
        role="group"
        aria-label="Vistas de inventario"
      >
        <Button
          variant={view === "stock" ? "default" : "outline"}
          aria-pressed={view === "stock"}
          onClick={() => setView("stock")}
        >
          Inventario actual
        </Button>
        <Button
          variant={view === "comparison" ? "default" : "outline"}
          aria-pressed={view === "comparison"}
          onClick={() => setView("comparison")}
        >
          Comparar conteos
        </Button>
        <Button
          variant={view === "forecast" ? "default" : "outline"}
          aria-pressed={view === "forecast"}
          onClick={() => setView("forecast")}
        >
          Próxima compra
        </Button>
        <Button
          variant={view === "orders" ? "default" : "outline"}
          aria-pressed={view === "orders"}
          onClick={() => setView("orders")}
        >
          Compras por pedido
        </Button>
        <Button
          variant={view === "metrics" ? "default" : "outline"}
          aria-pressed={view === "metrics"}
          onClick={() => setView("metrics")}
        >
          Análisis de compras
        </Button>
      </div>
      {view === "stock" ? (
        <InventoryStock businessId={businessId} />
      ) : view === "comparison" ? (
        <InventoryComparison key={businessId} businessId={businessId} />
      ) : view === "metrics" ? (
        <InventoryDashboard businessId={businessId} />
      ) : view === "orders" ? (
        <InventoryOrderList businessId={businessId} />
      ) : null}
      <Activity mode={view === "forecast" ? "visible" : "hidden"}>
        <InventoryForecast key={businessId} businessId={businessId} />
      </Activity>
    </>
  );
}
