"use client";

import { useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "./ui/table";
import { formatDay, formatProductName } from "../lib/analytics-display.mjs";

const number = (value) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(
        value,
      );
const date = (value) =>
  new Intl.DateTimeFormat("es-CO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(value);
const methods = {
  mean: "Promedio histórico",
  weekdayMean: "Promedio por día de semana",
  weekdaySmooth: "Suavizado por día de semana",
};

export default function InventoryForecast({ businessId }) {
  const calculate = useAction(api.inventoryForecast.calculate);
  const business = useQuery(api.businesses.current, {});
  const [days, setDays] = useState("");
  const [request, setRequest] = useState({});
  const [copyState, setCopyState] = useState({});
  const pending = useRef(false);
  const key = JSON.stringify([businessId, days]);
  const result = request.key === key ? request.result : null;
  const loading = request.key === key && request.loading;
  const outdated =
    result &&
    (business?._id !== businessId || business?.revision !== result.revision);
  const purchaseRows =
    result?.products.filter(
      (row) => Number.isSafeInteger(row.suggested) && row.suggested > 0,
    ) ?? [];
  const purchaseText = result
    ? [
        `Compra sugerida · ${result.warehouse}`,
        `Cobertura: ${date(result.through)} – ${date(result.until)}`,
        "",
        ...purchaseRows.map(
          (row) =>
            `${formatProductName(row.name)} (${row.code}): ${number(row.suggested)} ${row.suggested === 1 ? "unidad" : "unidades"}`,
        ),
        "",
        `Total: ${number(purchaseRows.reduce((sum, row) => sum + row.suggested, 0))} unidades individuales (no cajas).`,
        ...(purchaseRows.some((row) => row.stockAssumedZero)
          ? [
              "",
              `Saldo asumido: 0 unidades al corte del ${date(result.through)} para los productos sin saldo calculado válido:`,
              ...purchaseRows
                .filter((row) => row.stockAssumedZero)
                .map((row) => `${formatProductName(row.name)} (${row.code})`),
            ]
          : []),
        ...(result.blockedCount > 0
          ? [
              "",
              "Sin historial suficiente para calcular, no incluidos:",
              ...result.products
                .filter((row) => row.suggested === null)
                .map((row) => `${formatProductName(row.name)} (${row.code})`),
            ]
          : []),
      ].join("\n")
    : "";
  const copyStatus = copyState.result === result ? copyState.status : null;
  async function copyPurchase() {
    if (outdated || !purchaseRows.length) return;
    setCopyState({ result, status: "copying" });
    try {
      await navigator.clipboard.writeText(purchaseText);
      setCopyState({ result, status: "copied" });
    } catch {
      setCopyState({ result, status: "manual" });
    }
  }
  async function run(event) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setRequest({ key, loading: true });
    try {
      const result = await calculate({
        businessId,
        ...(days ? { days: Number(days) } : {}),
      });
      setRequest({ key, result });
    } catch (error) {
      setRequest({
        key,
        error:
          typeof error?.data === "string"
            ? error.data
            : "No se pudo calcular la compra. Inténtalo de nuevo.",
      });
    } finally {
      pending.current = false;
    }
  }
  return (
    <section className="space-y-4" aria-label="Predicción de compra de arepas">
      <Card className="cloud-card p-6!">
        <h2>Tu próxima compra</h2>
        <p>
          Calcula cuántas arepas pedir según tus ventas y el inventario
          disponible.
        </p>
        <form onSubmit={run} className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="forecast-days">¿Para cuántos días?</Label>
            <Input
              id="forecast-days"
              className="mt-2 max-w-xs"
              type="number"
              min="2"
              max="90"
              step="1"
              placeholder="Usar días configurados"
              value={days}
              disabled={loading}
              onChange={(event) => setDays(event.target.value)}
              aria-describedby="forecast-days-help"
            />
          </div>
          <Button type="submit" disabled={loading}>
            {loading
              ? "Calculando…"
              : result
                ? "Actualizar compra"
                : "Calcular compra"}
          </Button>
        </form>
        <p
          id="forecast-days-help"
          className="mt-3 text-sm text-muted-foreground"
        >
          Incluye el tiempo de entrega. Si dejas el campo vacío, usamos los días
          configurados.
        </p>
        {loading && (
          <p role="status" className="mt-3">
            Preparando tu lista de compra…
          </p>
        )}
        {request.key === key && request.error && (
          <p role="alert" className="mt-3">
            {request.error}
          </p>
        )}
      </Card>
      {result && (
        <Card className="cloud-card p-6!">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2>
                {result.products.length === result.blockedCount
                  ? "Aún no hay una compra calculada"
                  : number(result.totalSuggested) + " arepas para comprar"}
              </h2>
              <p>
                {purchaseRows.length} productos · Cobertura de {result.days}{" "}
                días
              </p>
            </div>
            <Button
              type="button"
              disabled={
                outdated || !purchaseRows.length || copyStatus === "copying"
              }
              onClick={copyPurchase}
              aria-describedby="purchase-copy-status"
            >
              {copyStatus === "copying" ? "Copiando…" : "Copiar pedido"}
            </Button>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {result.warehouse} · Del {date(result.through)} al{" "}
            {date(result.until)}.
          </p>
          {outdated && (
            <p role="status" className="mt-3">
              Hay nuevos datos de ventas. Pulsa «Actualizar compra» antes de
              copiar el pedido.
            </p>
          )}
          {result.assumedStockCount > 0 && (
            <p className="mt-3 rounded-md bg-muted p-3 text-sm">
              Usamos <strong>0 unidades al corte</strong> en{" "}
              {result.assumedStockCount} productos sin saldo calculado válido.
              Las cantidades de compra son estimadas; no se modifica el
              inventario registrado.
            </p>
          )}
          {result.blockedCount > 0 && (
            <p className="mt-3 text-sm">
              {result.blockedCount} productos no tienen historial suficiente
              para calcular su compra y no se incluyen en el total.
            </p>
          )}
          <p
            id="purchase-copy-status"
            role="status"
            className="mt-3 text-sm text-muted-foreground"
          >
            {outdated
              ? "Actualiza la compra para copiarla."
              : !purchaseRows.length
                ? "No hay cantidades para copiar."
                : copyStatus === "copied"
                  ? "Pedido copiado. Ya puedes pegarlo en un mensaje."
                  : copyStatus === "manual"
                    ? "Selecciona y copia el texto de abajo."
                    : "Copia la lista para compartirla. No se envía ningún pedido automáticamente."}
          </p>
          {!outdated && copyStatus === "manual" && (
            <div className="mt-3 space-y-2">
              <Label htmlFor="purchase-copy-text">Texto del pedido</Label>
              <textarea
                id="purchase-copy-text"
                className="w-full rounded-md border bg-background p-3 text-sm"
                rows={Math.min(12, purchaseText.split("\n").length)}
                readOnly
                value={purchaseText}
                onFocus={(event) => event.target.select()}
              />
            </div>
          )}
          <Table className="mt-4">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Producto</TableHead>
                <TableHead scope="col">Saldo usado</TableHead>
                <TableHead scope="col" className="text-right">
                  Comprar
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.products.map((row) => (
                <TableRow key={row.code}>
                  <TableCell>
                    <strong>{formatProductName(row.name)}</strong>
                    <span className="block text-xs text-muted-foreground">
                      {row.code}
                    </span>
                  </TableCell>
                  <TableCell>
                    {number(row.stockUsed)}
                    <span className="block text-xs text-muted-foreground">
                      {row.stockAssumedZero
                        ? "0 asumido al corte"
                        : "Calculado al corte"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {row.suggested === null
                      ? "Sin cálculo"
                      : row.suggested === 0
                        ? "No hace falta"
                        : number(row.suggested) +
                          (row.suggested === 1 ? " unidad" : " unidades")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!result.products.length && (
            <p role="status" className="mt-4">
              No hay arepas en el historial de esta bodega.
            </p>
          )}
          <details className="mt-5 text-sm">
            <summary className="cursor-pointer font-semibold">
              Ver detalles del cálculo
            </summary>
            <div className="mt-3 space-y-3">
              <p>
                Calculado el {date(result.calculatedAt)}. Historial completo:{" "}
                {formatDay(result.from)} – {formatDay(result.to)}. Los filtros
                de ventas y compras no cambian esta estimación.
              </p>
              <p>
                Compra = ventas esperadas + reserva − saldo usado − entradas
                previstas. Se redondea hacia arriba a unidades individuales,
                nunca a cajas. El saldo usado es el conteo base más entradas,
                menos ventas y consumo, más ajustes posteriores al conteo, hasta
                la fecha de corte. Si no hay conteo base o el saldo es negativo,
                se usa 0 para esta estimación. Los datos pendientes de
                sincronización o revisión no reemplazan un saldo calculado por
                cero.
              </p>
              {result.warnings?.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
              {(result.unknownDays > 0 || result.unconfirmedDays > 0) && (
                <p>
                  {result.unknownDays} días sin información se omiten, sin
                  contarlos como cero. {result.unconfirmedDays} días tienen
                  ventas observadas que podrían estar incompletas.
                </p>
              )}
              <Table>
                <TableHeader>
                  <TableRow>
                    {[
                      "Producto",
                      "Ventas esperadas",
                      "Reserva",
                      "Por recibir",
                      "Método e historial",
                    ].map((label) => (
                      <TableHead key={label} scope="col">
                        {label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.products.map((row) => (
                    <TableRow key={row.code}>
                      <TableCell>
                        {formatProductName(row.name)}
                        <span className="block text-xs text-muted-foreground">
                          {row.code}
                        </span>
                      </TableCell>
                      <TableCell>{number(row.projection?.demand)}</TableCell>
                      <TableCell>
                        {row.projection?.evaluated
                          ? number(row.projection.buffer)
                          : "—"}
                      </TableCell>
                      <TableCell>{number(row.incoming)}</TableCell>
                      <TableCell className="min-w-60 max-w-md">
                        {row.projection && (
                          <p>
                            {methods[row.projection.method]} ·{" "}
                            {row.projection.observedDays} días observados. Error
                            medio: {number(row.projection.mae)} unidades en{" "}
                            {row.projection.evaluations} pruebas.
                          </p>
                        )}
                        {row.reasons.map((reason) => (
                          <p key={reason}>{reason}</p>
                        ))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p>
                Solo códigos AA o categorías AA/arepas; se excluyen bebidas,
                postres y combos. Se incluyen ventas y consumo interno, sin
                descontar devoluciones otra vez.
              </p>
              <p>
                Se elige el menor error histórico entre promedio general,
                promedio por día de semana y suavizado por día de semana (20 %
                de peso reciente). Cada prueba usa únicamente datos anteriores.
                La reserva usa el percentil 90 de los errores, con mínimo de
                cero; no garantiza disponibilidad futura.
              </p>
              <p>
                El día incompleto no entrena el modelo y los días parciales de
                la cobertura se prorratean por horas. Las entradas confirmadas
                se estiman para el día siguiente a las 15:00. Revisa entrega y
                caducidad antes de comprar.
              </p>
              <p>
                Puedes cambiar de sección y volver sin perder la lista.
                «Actualizar compra» vuelve a calcularla con los datos
                disponibles.
              </p>
              <p>
                Fuentes:{" "}
                <a
                  className="underline"
                  href="https://otexts.com/fpp3/toolbox.html"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  validación temporal
                </a>{" "}
                y{" "}
                <a
                  className="underline"
                  href="https://otexts.com/fpp3/exponential-smoothing.html"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  suavizado exponencial
                </a>
                .
              </p>
            </div>
          </details>
        </Card>
      )}
    </section>
  );
}
