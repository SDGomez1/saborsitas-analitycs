"use client";

import { useState } from "react";
import ProductSortHeader from "./ProductSortHeader.jsx";
import { sortProductRows } from "../lib/product-sort.mjs";

import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { Table, TableHeader, TableBody, TableRow, TableCell } from "./ui/table";
import {
  formatMoney as money,
  formatPercent as percent,
  formatNumber as number,
} from "../lib/analytics-display.mjs";

export default function ProductOverview({ data, onProduct }) {
  const [showAll, setShowAll] = useState(false);
  const [sort, setSort] = useState({ key: "net", direction: "desc" });
  const products = data.products ?? [];
  const available = BigInt(data.totals.net) > 0n;
  const core = available
    ? products.filter((product) => product.segment === "A")
    : [];
  const last = core.at(-1);
  const negative = products.some((product) => BigInt(product.net) < 0n);
  const rows = sortProductRows(showAll ? products : core, sort);
  const max = products.reduce(
    (largest, product) =>
      BigInt(product.net) > largest ? BigInt(product.net) : largest,
    1n,
  );
  return (
    <Card className="cloud-card product-overview">
      <div className="cloud-section-title">
        <div>
          <h2>Productos que generan el 80 % de las ventas</h2>
        </div>
      </div>
      {available ? (
        <>
          <div className="product-overview-grid">
            <div className="product-concentration">
              <span>Tu grupo principal de productos</span>
              <strong>
                {number(core.length)} de {number(products.length)}
              </strong>
              <p>
                Generan el <b>{percent(last?.cumulative)}</b> de las ventas sin
                impuestos:{" "}
                <b>
                  {money(
                    core
                      .reduce(
                        (total, product) => total + BigInt(product.net),
                        0n,
                      )
                      .toString(),
                  )}
                </b>
                .
              </p>
            </div>
            <div
              className="product-revenue-ranking"
              aria-label="Diez productos con mayor venta sin impuestos"
            >
              <h3>Productos que más venden</h3>
              {products.slice(0, 10).map((product) => (
                <div className="product-revenue-row" key={product.code}>
                  <Button variant="link" onClick={() => onProduct(product)}>
                    {product.name}
                    <span className="sr-only"> · {product.code}</span>
                  </Button>
                  <strong>{money(product.net)}</strong>
                  <div className="product-revenue-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${BigInt(product.net) > 0n ? Number((BigInt(product.net) * 10000n) / max) / 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
          {negative && (
            <p className="cloud-card-note">
              Las ventas netas negativas pueden llevar el acumulado por encima
              del 100 %.
            </p>
          )}
          <div className="cloud-section-title">
            <h3>
              {showAll
                ? "Participación de todos los productos"
                : "Productos que completan el 80 %"}
            </h3>
            <Button
              variant="outline"
              aria-pressed={showAll}
              onClick={() => setShowAll((value) => !value)}
            >
              {showAll ? "Ver grupo del 80 %" : "Ver todos los productos"}
            </Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  "Producto / código",
                  "Venta sin impuestos",
                  "% de ventas",
                  "% acumulado",
                  "Grupo ABC",
                ].map((label, index) => (
                  <ProductSortHeader
                    column={
                      ["name", "net", "share", "cumulative", "segment"][index]
                    }
                    sort={sort}
                    onSort={setSort}
                    key={label}
                  >
                    {label}
                  </ProductSortHeader>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((product) => (
                <TableRow key={product.code}>
                  <TableCell className="cloud-text-cell">
                    <Button variant="link" onClick={() => onProduct(product)}>
                      {product.name}
                    </Button>
                    <small>{product.code}</small>
                  </TableCell>
                  <TableCell>{money(product.net)}</TableCell>
                  <TableCell>{percent(product.share)}</TableCell>
                  <TableCell>{percent(product.cumulative)}</TableCell>
                  <TableCell>{product.segment}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="cloud-card-note">
            A: hasta el 80 % de las ventas netas; B: hasta el 95 %; C: el resto.
            El acumulado sigue el orden por ventas y los filtros del período.
          </p>
        </>
      ) : (
        <p className="restaurant-empty">
          Se necesitan ventas netas totales mayores que cero para calcular la
          participación.
        </p>
      )}
    </Card>
  );
}
