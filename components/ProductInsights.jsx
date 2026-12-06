"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { buildProductInsights } from "../lib/product-insights.mjs";
import {
  formatMoney as money,
  formatNumber as number,
  formatPercent as percent,
} from "../lib/analytics-display.mjs";

export default function ProductInsights({ data, onProduct }) {
  const insight = useMemo(() => buildProductInsights(data), [data]);
  const [mode, setMode] = useState("frequency");
  const discounts = mode === "discounts";
  const rows = discounts ? insight.discountedProducts : insight.popularProducts;
  return (
    <Card className="cloud-card restaurant-products">
      <div className="cloud-section-title">
        <div>
          <span className="cloud-eyebrow">FRECUENCIA Y DESCUENTOS</span>
          <h2>
            {discounts
              ? "¿Qué productos concentran los descuentos?"
              : "¿Qué productos aparecen en más facturas?"}
          </h2>
          <p>
            {discounts
              ? `Los productos con descuento acumulado positivo suman ${money(insight.positiveDiscount)} en el período.`
              : `Presencia en las ${number(insight.invoiceCount)} facturas de los filtros seleccionados.`}
          </p>
        </div>
      </div>
      <div className="restaurant-switch">
        <div
          className="restaurant-mode-switch"
          role="group"
          aria-label="Frecuencia y descuentos por producto"
        >
          {[
            ["frequency", "Más frecuentes"],
            ["discounts", "Mayores descuentos"],
          ].map(([key, label]) => (
            <Button
              key={key}
              variant={mode === key ? "default" : "ghost"}
              aria-pressed={mode === key}
              onClick={() => setMode(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      <div className="restaurant-product-list">
        {rows.length ? (
          rows.slice(0, 5).map((product) => (
            <div className="restaurant-product" key={product.code}>
              <div>
                <strong>{product.name}</strong>
                <span>
                  {product.code} · {number(product.invoiceCount)} facturas
                </span>
              </div>
              <div>
                <strong>
                  {discounts
                    ? money(product.discount)
                    : percent(product.invoiceShare)}
                </strong>
                <span>
                  {discounts
                    ? `${percent(product.discountShare)} del descuento positivo acumulado`
                    : "de las facturas seleccionadas"}
                </span>
              </div>
              {onProduct && (
                <Button variant="outline" onClick={() => onProduct(product)}>
                  Ver producto<span className="sr-only"> {product.name}</span>
                </Button>
              )}
            </div>
          ))
        ) : (
          <p className="restaurant-empty">
            {discounts
              ? "No hay productos con descuento acumulado positivo en esta selección."
              : "No hay productos con facturas en esta selección."}
          </p>
        )}
      </div>
      <p className="cloud-card-note">
        {discounts
          ? "Hasta cinco productos ordenados por descuento informado. Los descuentos ya están aplicados en las ventas; no se restan de nuevo. Este valor no mide cuánto aumentaron las ventas por una promoción."
          : "Hasta cinco productos ordenados por número de facturas. Un producto cuenta una vez por factura, aunque tenga varias unidades o líneas. Los porcentajes no se suman: una factura puede incluir varios productos."}
        {discounts &&
          insight.hasNegativeDiscount &&
          " Se excluyen del porcentaje los productos con descuento acumulado cero o negativo."}
      </p>
    </Card>
  );
}
