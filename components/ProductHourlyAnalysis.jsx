"use client";

import { useMemo, useState } from "react";
import ProductSortHeader from "./ProductSortHeader.jsx";
import { sortProductRows } from "../lib/product-sort.mjs";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { NativeSelect } from "./ui/native-select";
import { ChartContainer, ChartTooltip } from "./ui/chart";
import {
  formatMoney,
  formatNumber,
  formatQuantity,
} from "../lib/analytics-display.mjs";
import { rankHourlyProducts } from "../lib/product-hourly.mjs";

const config = { value: { label: "Productos", color: "var(--chart-3)" } };

function HourTooltip({ active, payload }) {
  const product = payload?.[0]?.payload;
  if (!active || !product) return null;
  return (
    <div className="summary-tooltip">
      <strong>
        {product.name} · {product.code}
      </strong>
      <div>
        <span>Unidades</span>
        <b>{formatQuantity(product.quantity)}</b>
      </div>
      <div>
        <span>Ventas netas</span>
        <b>{formatMoney(product.net)}</b>
      </div>
      <div>
        <span>Facturas con el producto</span>
        <b>{formatNumber(product.invoiceCount)}</b>
      </div>
    </div>
  );
}

export default function ProductHourlyAnalysis({ rows, onProduct }) {
  const [hour, setHour] = useState("");
  const [order, setOrder] = useState("net");
  const [tableSort, setTableSort] = useState({ key: "net", direction: "desc" });
  const hours = useMemo(() => rankHourlyProducts(rows, order), [rows, order]);
  const selected =
    hours.find((row) => row.hour === hour) ??
    hours.find((row) => row.products.length) ??
    hours[0];
  const products = selected?.products ?? [];
  const chart = products.slice(0, 10).map((product) => ({
    ...product,
    label: `${product.name} · ${product.code}`,
    value: order === "net" ? Number(product.net) / 1000000 : product.quantity,
  }));
  return (
    <Card className="summary-chart-card product-hourly">
      <div className="summary-chart-heading">
        <div>
          <h2>¿Qué productos se venden por hora?</h2>
          <p>
            Explora el menú de cada hora, acumulado durante el período y con los
            filtros seleccionados.
          </p>
        </div>
      </div>
      {rows === undefined ? (
        <p className="summary-chart-empty">
          El detalle de productos por hora no está disponible en este reporte.
        </p>
      ) : (
        <>
          <div className="cloud-controls">
            <Label>
              Hora del reporte
              <NativeSelect
                value={selected?.hour ?? ""}
                onChange={(event) => setHour(event.target.value)}
                disabled={!hours.length}
              >
                {hours.map((row) => (
                  <option key={row.hour} value={row.hour}>
                    {row.hour}:00–{row.hour}:59
                    {row.products.length ? "" : " · Sin registros"}
                  </option>
                ))}
              </NativeSelect>
            </Label>
            <Label>
              Ordenar productos por
              <NativeSelect
                value={order}
                onChange={(event) => {
                  setOrder(event.target.value);
                  setTableSort({ key: event.target.value, direction: "desc" });
                }}
              >
                <option value="quantity">Unidades vendidas</option>
                <option value="net">Ventas netas</option>
              </NativeSelect>
            </Label>
          </div>
          {products.length ? (
            <>
              <p className="summary-chart-note">
                {selected.hour}:00–{selected.hour}:59 ·{" "}
                {formatNumber(products.length)} productos con registros. Mayor{" "}
                {order === "net" ? "venta neta" : "cantidad vendida"}:{" "}
                {products[0].name} ·{" "}
                {order === "net"
                  ? formatMoney(products[0].net)
                  : `${formatQuantity(products[0].quantity)} unidades`}
                . El gráfico muestra los primeros{" "}
                {Math.min(10, products.length)}.
              </p>
              <ChartContainer
                config={config}
                className="summary-main-chart"
                style={{ height: Math.max(220, chart.length * 38) }}
                aria-label={`Productos por ${order === "net" ? "ventas netas" : "unidades"} a las ${selected.hour}:00`}
              >
                <BarChart
                  accessibilityLayer
                  data={chart}
                  layout="vertical"
                  margin={{ top: 8, right: 24, left: 8, bottom: 8 }}
                >
                  <CartesianGrid horizontal={false} strokeDasharray="3 5" />
                  <XAxis
                    type="number"
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value) =>
                      `${order === "net" ? "$ " : ""}${formatNumber(value)}`
                    }
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={140}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(label) =>
                      label.length > 21 ? `${label.slice(0, 20)}…` : label
                    }
                  />
                  <ChartTooltip content={<HourTooltip />} />
                  <Bar
                    dataKey="value"
                    fill="var(--color-value)"
                    radius={[0, 3, 3, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ChartContainer>
              <details className="summary-table">
                <summary>
                  Ver todos los productos de las {selected.hour}:00
                </summary>
                <div className="summary-value-table">
                  <table>
                    <caption className="sr-only">
                      Productos entre las {selected.hour}:00 y las{" "}
                      {selected.hour}:59
                    </caption>
                    <thead>
                      <tr>
                        <ProductSortHeader
                          column="name"
                          sort={tableSort}
                          onSort={setTableSort}
                        >
                          Producto / código
                        </ProductSortHeader>
                        <ProductSortHeader
                          column="quantity"
                          sort={tableSort}
                          onSort={setTableSort}
                        >
                          Unidades
                        </ProductSortHeader>
                        <ProductSortHeader
                          column="net"
                          sort={tableSort}
                          onSort={setTableSort}
                        >
                          Ventas netas
                        </ProductSortHeader>
                        <ProductSortHeader
                          column="invoiceCount"
                          sort={tableSort}
                          onSort={setTableSort}
                        >
                          Facturas con el producto
                        </ProductSortHeader>
                        {onProduct && <th scope="col">Detalle</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {sortProductRows(products, tableSort).map((product) => (
                        <tr key={product.code}>
                          <th scope="row">
                            {product.name} · {product.code}
                          </th>
                          <td>{formatQuantity(product.quantity)}</td>
                          <td>{formatMoney(product.net)}</td>
                          <td>{formatNumber(product.invoiceCount)}</td>
                          {onProduct && (
                            <td>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => onProduct(product)}
                              >
                                Ver producto
                                <span className="sr-only"> {product.name}</span>
                              </Button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <p className="summary-chart-empty">
              No hay registros de productos para esta hora y estos filtros.
            </p>
          )}
          <p className="summary-chart-note">
            Se conserva la hora del reporte de Vendty. Las ventas netas no
            incluyen impuestos y ya incluyen descuentos. Cada producto cuenta
            una vez por factura; los conteos de distintos productos no se suman
            como facturas únicas.
          </p>
        </>
      )}
    </Card>
  );
}
