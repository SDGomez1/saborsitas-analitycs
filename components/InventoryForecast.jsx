"use client";

import { useEffect, useRef, useState } from "react";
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
  const [now, setNow] = useState(Date.now);
  const [copyState, setCopyState] = useState({});
  const pending = useRef(false);
  const key = JSON.stringify([businessId, days]);
  const result = request.key === key ? request.result : null;
  const loading = request.key === key && request.loading;
  const isOutdated = (at) =>
    result &&
    (business?._id !== businessId ||
      business?.revision !== result.revision ||
      at - result.calculatedAt > 120000 ||
      at - result.through > 2 * 3600000);
  const outdated = isOutdated(now);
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
        ...(result.blockedCount > 0
          ? [
              "",
              "Lista parcial. Pendientes de verificar, no incluidos:",
              ...result.products
                .filter((row) => row.suggested === null)
                .map((row) => `${formatProductName(row.name)} (${row.code})`),
            ]
          : []),
      ].join("\n")
    : "";
  const copyStatus = copyState.result === result ? copyState.status : null;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  async function copyPurchase() {
    if (isOutdated(Date.now()) || !purchaseRows.length) {
      setNow(Date.now());
      return;
    }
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
      setNow(Date.now());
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
        <h2>Qué comprar en el próximo pedido</h2>
        <p>
          Solo arepas: códigos AA o categoría AA/arepas. Se excluyen bebidas,
          postres y combos. Usa todo el historial disponible de la bodega de
          inventario, independientemente de los filtros de ventas y compras.
        </p>
        <form onSubmit={run} className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="forecast-days">
              Días a cubrir desde el corte de inventario
            </Label>
            <Input
              id="forecast-days"
              className="mt-2 max-w-xs"
              type="number"
              min="2"
              max="90"
              step="1"
              placeholder="Cobertura configurada"
              value={days}
              disabled={loading}
              onChange={(event) => setDays(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={loading}>
            {loading ? "Calculando…" : "Calcular próxima compra"}
          </Button>
        </form>
        <p className="mt-3 text-sm text-muted-foreground">
          Incluye en la cobertura el tiempo de entrega y los días hasta la
          siguiente reposición. Si dejas el campo vacío, se usa la cobertura
          configurada. El cálculo no registra ni envía pedidos.
        </p>
        {loading && (
          <p role="status" className="mt-3">
            Analizando el historial completo de ventas y las existencias…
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
          <h2>Compra sugerida para {result.days} días</h2>
          <p>
            {result.warehouse} · Ventas históricas: {formatDay(result.from)} –{" "}
            {formatDay(result.to)}.
          </p>
          <p>
            Cobertura: {date(result.through)} – {date(result.until)}. Calculado:{" "}
            {date(result.calculatedAt)}.
          </p>
          {outdated ? (
            <p role="status" className="mt-3">
              El resultado necesita actualizarse. Vuelve a calcular antes de
              preparar el pedido.
            </p>
          ) : (
            <p className="mt-3">
              <strong>
                {result.products.length === result.blockedCount
                  ? "Sin cantidades verificadas"
                  : `${number(result.totalSuggested)} unidades sugeridas`}
              </strong>
              {result.blockedCount > 0 &&
                ` · ${result.blockedCount} productos pendientes de verificar; no están incluidos en el total.`}
            </p>
          )}
          {(result.unknownDays > 0 || result.unconfirmedDays > 0) && (
            <p className="mt-3 text-sm">
              {result.unknownDays} días sin información se omiten, no se cuentan
              como cero. {result.unconfirmedDays} días tienen ventas observadas
              sin cobertura confirmada y podrían estar incompletos.
            </p>
          )}
          <div className="mt-4 space-y-2">
            <Button
              type="button"
              variant="outline"
              disabled={
                outdated || !purchaseRows.length || copyStatus === "copying"
              }
              onClick={copyPurchase}
              aria-describedby="purchase-copy-status"
            >
              {copyStatus === "copying"
                ? "Copiando…"
                : "Copiar cantidades de compra"}
            </Button>
            <p
              id="purchase-copy-status"
              role="status"
              className="text-sm text-muted-foreground"
            >
              {outdated
                ? "Actualiza el cálculo para copiar las cantidades."
                : !purchaseRows.length
                  ? "No hay cantidades verificadas mayores que cero para copiar."
                  : copyStatus === "copied"
                    ? "Cantidades copiadas. Ya puedes pegarlas en un mensaje."
                    : copyStatus === "manual"
                      ? "No se pudo acceder al portapapeles. Selecciona y copia el texto de abajo."
                      : "Copia los productos con compra sugerida mayor que cero, en unidades individuales."}
            </p>
            {!outdated && copyStatus === "manual" && (
              <>
                <Label htmlFor="purchase-copy-text">Texto de la compra</Label>
                <textarea
                  id="purchase-copy-text"
                  className="w-full rounded-md border bg-background p-3 text-sm"
                  rows={Math.min(12, purchaseText.split("\n").length)}
                  readOnly
                  value={purchaseText}
                  onFocus={(event) => event.target.select()}
                />
              </>
            )}
          </div>
          <Table className="mt-4">
            <TableHeader>
              <TableRow>
                {[
                  "Arepa",
                  "Demanda prevista",
                  "Margen de seguridad",
                  "Saldo al corte",
                  "Entradas en cobertura",
                  "Comprar",
                  "Validación",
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
                    <strong>{formatProductName(row.name)}</strong>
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
                  <TableCell>{number(row.available)}</TableCell>
                  <TableCell>{number(row.incoming)}</TableCell>
                  <TableCell className="font-semibold">
                    {outdated
                      ? "Actualizar"
                      : row.suggested === null
                        ? "Por verificar"
                        : number(row.suggested)}
                  </TableCell>
                  <TableCell className="min-w-60 max-w-md text-sm">
                    {row.projection && (
                      <p>
                        {methods[row.projection.method]} ·{" "}
                        {row.projection.observedDays} días observados desde{" "}
                        {formatDay(row.from)}. Error:{" "}
                        {number(row.projection.mae)} unidades en{" "}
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
          {!result.products.length && (
            <p role="status" className="mt-4">
              No hay productos AA/arepas en el historial de esta bodega.
            </p>
          )}
          <details className="mt-5 text-sm">
            <summary className="cursor-pointer font-semibold">
              Cómo se calcula y cómo interpretar la compra
            </summary>
            <div className="mt-3 space-y-2">
              <p>
                Comprar = demanda prevista + margen de seguridad − saldo −
                entradas previstas dentro de la cobertura, redondeado hacia
                arriba y nunca por debajo de cero. Las cantidades son arepas
                individuales, no cajas del proveedor.
              </p>
              <p>
                Se compara el promedio histórico con el promedio y el suavizado
                por día de semana (peso reciente del 20 %). Cada prueba predice
                una cobertura completa usando solamente días anteriores. Se
                elige el menor error absoluto medio; todos los días conocidos
                actualizan los modelos.
              </p>
              <p>
                El margen usa el percentil 90 de los errores históricos de
                subestimación, con un mínimo de cero. Es una reserva
                orientativa; no garantiza un nivel de servicio. La selección y
                el error usan las mismas pruebas.
              </p>
              <p>
                Se incluyen ventas y consumo interno. Las devoluciones no se
                descuentan otra vez. Se excluye el día incompleto del
                entrenamiento y la demanda de días parciales se prorratea por
                horas. Los días anteriores a la primera venta de cada producto
                no se suponen ventas en cero.
              </p>
              <p>
                Las entradas mantienen la regla actual: día siguiente a la
                confirmación a las 15:00. Una entrada tardía puede dejar un
                faltante antes de su llegada. Revisa caducidad, capacidad y
                fecha de entrega antes de comprar; el historial de ventas no
                mide ventas perdidas por agotamiento.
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
