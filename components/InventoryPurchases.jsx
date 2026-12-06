"use client";

import { usePaginatedQuery } from "convex/react";
import { useState } from "react";
import InventoryDashboard from "./InventoryDashboard.jsx";
import InventoryStock from "./InventoryStock.jsx";
import { api } from "../convex/_generated/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  const { results, status, loadMore } = usePaginatedQuery(
    api.inventoryPurchases.list,
    { businessId },
    { initialNumItems: 20 },
  );
  return (
    <div className="space-y-4">
      <Card className="cloud-card p-6!">
        <h2>Inventario comprado a Sabrositas</h2>
        <p>
          Los pedidos confirmados por correo se registran como recibidos. Las
          cantidades y los costos de compra se consultan aquí, separados del
          análisis de ventas.
        </p>
        <p>
          Importes en pesos colombianos. La fecha y hora corresponden a la
          confirmación del proveedor.
        </p>
      </Card>
      {status === "LoadingFirstPage" ? (
        <p role="status">Consultando compras de inventario…</p>
      ) : results.length === 0 ? (
        <Card className="cloud-card p-6!">
          <h2>Todavía no hay compras de inventario</h2>
          <p>
            Conecta Gmail o solicita una búsqueda en Conexiones. La primera
            búsqueda incluye los últimos 30 días.
          </p>
        </Card>
      ) : (
        results.map((purchase) => (
          <Card key={purchase._id} className="cloud-card p-6!">
            <details>
              <summary className="cursor-pointer">
                <strong>Pedido n°{purchase.orderNumber}</strong>{" "}
                <Badge variant="secondary">
                  {purchase.status === "received"
                    ? "Recibido"
                    : "Requiere revisión"}
                </Badge>
                {purchase.order && (
                  <span>
                    {" "}
                    ·{" "}
                    {purchase.order.confirmedAt
                      .replace("T", " ")
                      .slice(0, 16)}{" "}
                    · {purchase.order.quantity} unidades ·{" "}
                    {amount(purchase.order.totalCents)}
                  </span>
                )}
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
  const [view, setView] = useState("metrics");
  return (
    <>
      <div
        className="mb-4 flex flex-wrap gap-2"
        role="group"
        aria-label="Vista de compras de inventario"
      >
        <Button variant={view === "stock" ? "default" : "outline"} aria-pressed={view === "stock"} onClick={() => setView("stock")}>Existencias y reposición</Button>
        <Button
          variant={view === "metrics" ? "default" : "outline"}
          aria-pressed={view === "metrics"}
          onClick={() => setView("metrics")}
        >
          Métricas y proyecciones
        </Button>
        <Button
          variant={view === "orders" ? "default" : "outline"}
          aria-pressed={view === "orders"}
          onClick={() => setView("orders")}
        >
          Pedidos individuales
        </Button>
      </div>
      {view === "stock" ? <InventoryStock businessId={businessId} /> : view === "metrics" ? (
        <InventoryDashboard businessId={businessId} />
      ) : (
        <InventoryOrderList businessId={businessId} />
      )}
    </>
  );
}
