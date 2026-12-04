"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ReceiptText,
  Wallet,
  ShoppingBag,
  ChartNoAxesCombined,
  Clock3,
  CircleAlert,
  Utensils,
  Info,
  Boxes,
  ShoppingBasket,
} from "lucide-react";
import { buildRestaurantInsights } from "../lib/restaurant-insights.mjs";
import {
  formatMoney as money,
  formatNumber as number,
  formatQuantity as quantity,
  formatPercent as percent,
  formatDay,
} from "../lib/analytics-display.mjs";

export function RestaurantLoading() {
  return (
    <section className="restaurant-loading" aria-label="Cargando el análisis">
      <p>Estamos preparando las ventas y las oportunidades del período…</p>
      <div className="cloud-metrics" aria-hidden="true">
        {[0, 1, 2, 3].map((key) => (
          <Card className="cloud-metric" key={key}>
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="my-5 h-9 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </Card>
        ))}
      </div>
      <Card className="p-6" aria-hidden="true">
        <Skeleton className="mb-5 h-6 w-1/2" />
        <Skeleton className="h-40 w-full" />
      </Card>
    </section>
  );
}

export function RestaurantMetrics({ data, view = "summary" }) {
  const insight = useMemo(() => buildRestaurantInsights(data), [data]);
  let heading = "Resultados del período";
  let metrics = [
    [
      "Ventas sin impuestos",
      money(data.totals.net),
      "Con los descuentos ya aplicados.",
      Wallet,
    ],
    [
      "Facturas registradas",
      number(insight.count),
      "Una factura cuenta una vez; no equivale a una persona.",
      ReceiptText,
    ],
    [
      "Promedio por factura",
      money(insight.grossAverage),
      "Incluye impuestos. Sin propinas.",
      ShoppingBag,
    ],
    [
      "Después del costo de productos",
      money(data.totals.profit),
      "Aún faltan nómina, arriendo y comisiones. No es la ganancia final.",
      ChartNoAxesCombined,
    ],
  ];
  if (view === "products") {
    heading = "Productos del período";
    metrics = [
      [
        "Productos con registros",
        number(insight.products.length),
        "Productos distintos que aparecen en las ventas seleccionadas.",
        Boxes,
      ],
      [
        "Unidades informadas",
        quantity(data.totals.quantity),
        "Cantidad del reporte; no se descuentan devoluciones otra vez.",
        ShoppingBag,
      ],
      [
        "Productos por debajo del costo",
        number(insight.lossProducts.length),
        "Su venta acumulada sin impuestos no cubre el costo informado.",
        CircleAlert,
      ],
      [
        "Costos por revisar",
        number(insight.costReviewProducts.length),
        "Productos con costo total cero o negativo en esta selección.",
        Wallet,
      ],
    ];
  } else if (view === "baskets") {
    heading = "Compras conjuntas del período";
    const leadingPair = insight.pairs[0];
    const pairedProducts = new Set(insight.pairs.flatMap((pair) => pair.codes));
    metrics = [
      [
        "Parejas encontradas",
        number(insight.pairs.length),
        "Combinaciones distintas de dos productos en una misma factura.",
        ShoppingBasket,
      ],
      [
        "Productos en parejas",
        number(pairedProducts.size),
        "Cada producto se cuenta una vez, aunque aparezca en varias parejas.",
        Boxes,
      ],
      [
        "Mayor frecuencia de una pareja",
        leadingPair ? number(leadingPair.count) : "Sin datos",
        "Facturas que contienen la pareja más frecuente; puede haber empates.",
        ReceiptText,
      ],
      [
        "Presencia de la pareja más frecuente",
        leadingPair && insight.count > 0
          ? percent(leadingPair.count / insight.count)
          : "Sin datos",
        "Porcentaje de todas las facturas seleccionadas, no de las unidades.",
        ChartNoAxesCombined,
      ],
    ];
  } else if (view === "invoices") {
    heading = "Facturas del período";
    metrics = [
      [
        "Facturas seleccionadas",
        number(insight.count),
        "Total del período y los filtros, incluidas las demás páginas.",
        ReceiptText,
      ],
      [
        "Valor facturado con impuestos",
        money(data.totals.gross),
        "Suma de las facturas seleccionadas. No incluye propinas.",
        Wallet,
      ],
      [
        "Valor central de las facturas",
        money(insight.count > 0 ? data.median : null),
        "Mediana con impuestos: el punto medio al ordenar sus valores.",
        ShoppingBag,
      ],
      [
        "Facturas por debajo del costo",
        number(data.lossCount),
        "Su venta sin impuestos no cubre el costo informado de sus productos.",
        CircleAlert,
      ],
    ];
  }
  return (
    <section
      className="cloud-metrics restaurant-metrics"
      aria-label={heading}
    >
      {metrics.map(([label, value, note, Icon]) => (
        <Card className="cloud-metric" key={label}>
          <div className="cloud-metric-icon">
            <span>{label}</span>
            <Icon aria-hidden="true" />
          </div>
          <strong>{value}</strong>
          <small>{note}</small>
        </Card>
      ))}
    </section>
  );
}

function SectionTitle({ eyebrow, title, children, action }) {
  return (
    <div className="cloud-section-title">
      <div>
        {eyebrow && <span className="cloud-eyebrow">{eyebrow}</span>}
        <h2>{title}</h2>
        {children && <p>{children}</p>}
      </div>
      {action}
    </div>
  );
}

function ModeSwitch({ label, value, onChange, options }) {
  return (
    <div className="restaurant-mode-switch" role="group" aria-label={label}>
      {options.map(([key, title]) => (
        <Button
          key={key}
          variant={value === key ? "default" : "ghost"}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {title}
        </Button>
      ))}
    </div>
  );
}

function Series({ rows, mode, onSelect, hourly = false }) {
  const values = rows.map((row) =>
    mode === "orders" ? BigInt(row.invoiceCount ?? row.count) : BigInt(row.net),
  );
  const maximum = values.reduce(
    (max, value) =>
      (value < 0n ? -value : value) > max ? (value < 0n ? -value : value) : max,
    1n,
  );
  return (
    <div
      className="restaurant-series"
      role="list"
      aria-label={hourly ? "Resultados por hora" : "Resultados por fecha"}
    >
      {rows.map((row, index) => {
        const count = row.invoiceCount ?? row.count;
        const value = values[index];
        const width =
          Number(((value < 0n ? -value : value) * 10000n) / maximum) / 100;
        const label = hourly
          ? `${row.hour}:00–${row.hour}:59`
          : formatDay(row.day);
        const formatted = count
          ? mode === "orders"
            ? `${number(count)} facturas`
            : money(row.net)
          : "Sin registros";
        return (
          <div key={row.day ?? row.hour} role="listitem">
            <Button
              variant="ghost"
              className="restaurant-series-row"
              onClick={() => onSelect(row)}
              aria-label={`${label}: ${formatted}. Ver facturas`}
            >
              <span>{label}</span>
              <span className="restaurant-track" aria-hidden="true">
                <i
                  className={value < 0n ? "is-negative" : ""}
                  style={{ width: `${width}%` }}
                />
              </span>
              <strong>{formatted}</strong>
            </Button>
          </div>
        );
      })}
    </div>
  );
}

export function ProductInsights({ data, onProduct }) {
  const insight = useMemo(() => buildRestaurantInsights(data), [data]);
  const [mode, setMode] = useState("contribution");
  const rows =
    mode === "review" ? insight.lossProducts : insight.topContributors;
  return (
    <Card className="cloud-card restaurant-products">
      <SectionTitle eyebrow="TU MENÚ" title="Qué productos merecen atención">
        El aporte es la venta sin impuestos menos el costo informado por Vendty.
      </SectionTitle>
      <div className="restaurant-switch">
        <ModeSwitch
          label="Productos destacados"
          value={mode}
          onChange={setMode}
          options={[
            ["contribution", "Mayor aporte"],
            ["review", `Por debajo del costo (${insight.lossProducts.length})`],
          ]}
        />
      </div>
      <div className="restaurant-product-list">
        {rows.length ? (
          rows.slice(0, 5).map((product) => (
            <div className="restaurant-product" key={product.key}>
              <div>
                <strong>{product.name}</strong>
                <span>
                  {quantity(product.quantity)} unidades informadas ·{" "}
                  {number(product.invoiceCount)} facturas
                </span>
                {product.costNeedsReview && (
                  <Badge variant="outline">Revisar costo informado</Badge>
                )}
              </div>
              <div>
                <strong
                  className={BigInt(product.profit) < 0n ? "cloud-loss" : ""}
                >
                  {money(product.profit)}
                </strong>
                <span>
                  Aporte total · {money(product.contribution)} por unidad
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
            {mode === "review"
              ? "No hay productos con aporte total negativo en esta selección. Una venta individual sí podría estar por debajo de su costo."
              : "No hay productos con aporte positivo en esta selección."}
          </p>
        )}
      </div>
      <p className="cloud-card-note">
        {mode === "review"
          ? "Revisa precios, descuentos y consumo de empleados antes de hacer cambios. Se muestran hasta cinco productos con mayor diferencia negativa."
          : "Hasta cinco productos ordenados por su aporte total. Un costo de cero requiere revisión antes de decidir una promoción."}{" "}
        Las unidades son las informadas en el reporte; no se descuentan
        devoluciones otra vez.
      </p>
    </Card>
  );
}

export function BasketInsight({ data, onExplore }) {
  const insight = useMemo(() => buildRestaurantInsights(data), [data]);
  const pair = insight.pairs[0];
  if (!pair) return null;
  const tied =
    insight.pairs.filter((item) => item.count === pair.count).length > 1;
  return (
    <Card className="cloud-card restaurant-basket">
      <SectionTitle
        eyebrow="VENTA ACOMPAÑADA"
        title="Una combinación para explorar"
        action={
          onExplore && (
            <Button variant="outline" onClick={onExplore}>
              Ver combinaciones
            </Button>
          )
        }
      >
        {tied
          ? "Una de las combinaciones que más se repiten"
          : "La combinación que más se repite"}{" "}
        en las facturas seleccionadas.
      </SectionTitle>
      <div className="restaurant-basket-body">
        <ShoppingBag aria-hidden="true" />
        <div>
          <h3>
            {pair.base.name} + {pair.complement.name}
          </h3>
          <p>
            De <strong>{number(pair.baseCount)} facturas</strong> con{" "}
            {pair.base.name}, <strong>{number(pair.count)}</strong> también
            incluyen {pair.complement.name} ({percent(pair.attachment)}).
          </p>
          <p>
            En las otras {number(pair.withoutComplement)} no aparece ese
            acompañante. Puedes probar ofrecerlo y observar qué cambia, sin dar
            por hecho ventas adicionales.
          </p>
        </div>
      </div>
      <p className="cloud-card-note">
        Son productos que aparecen juntos, no un combo confirmado. La factura
        puede incluir devoluciones y otros productos.
      </p>
    </Card>
  );
}

export default function RestaurantOverview({ data, filters, onExplore }) {
  const insight = useMemo(
    () => buildRestaurantInsights(data, filters),
    [data, filters],
  );
  const [chartMode, setChartMode] = useState("orders");
  const [showAllHours, setShowAllHours] = useState(false);
  const peak = insight.peakHours[0];
  const allHours = (data.hourly ?? []).filter(
    (row) => (row.invoiceCount ?? row.count) > 0,
  );
  const rankedHours = [...allHours].sort(
    (a, b) =>
      (b.invoiceCount ?? b.count) - (a.invoiceCount ?? a.count) ||
      a.hour.localeCompare(b.hour),
  );
  const sixthCount = rankedHours[5]?.invoiceCount ?? rankedHours[5]?.count ?? 0;
  const hours = showAllHours
    ? allHours
    : rankedHours.filter(
        (row) => (row.invoiceCount ?? row.count) >= sixthCount,
      );
  const costWidth =
    insight.costShare === null
      ? 0
      : Math.min(100, Math.max(0, insight.costShare * 100));
  return (
    <div className="restaurant-overview">
      <div className="restaurant-context">
        <Badge variant="secondary">
          {filters.scope === "external"
            ? "Sin consumo de empleados"
            : filters.scope === "internal"
              ? "Solo consumo de empleados"
              : "Incluye consumo de empleados"}
        </Badge>
        <span>
          {insight.activeDays} de {data.daily.length} fechas con registros ·{" "}
          {filters.warehouse || "Todos los almacenes"} ·{" "}
          {filters.payment || "Todos los pagos"}
        </span>
      </div>
      <p className="restaurant-coverage-note">
        {insight.unobservedDays > 0
          ? `${insight.unobservedDays} fechas sin registros con estos filtros. No equivalen a días cerrados ni a ventas en cero.`
          : "Las fechas con registros no confirman que todos los reportes del período estén completos."}
      </p>
      {!insight.count ? (
        <Card className="cloud-card restaurant-empty" role="status">
          <h2>No hay ventas registradas para esta selección</h2>
          <p>
            Prueba otras fechas o quita los filtros. La ausencia de registros no
            confirma que el negocio estuviera cerrado.
          </p>
          <Button variant="outline" onClick={() => onExplore({ reset: true })}>
            Ver todo el período disponible
          </Button>
        </Card>
      ) : (
        <>
          <div className="restaurant-chart-heading">
            <div>
              <span className="cloud-eyebrow">EL RITMO DEL NEGOCIO</span>
              <h2>Cuándo se concentra la actividad</h2>
              <p>Selecciona una fecha o una hora para ver sus facturas.</p>
            </div>
            <ModeSwitch
              label="Qué comparar en los gráficos"
              value={chartMode}
              onChange={setChartMode}
              options={[
                ["orders", "Facturas"],
                ["sales", "Ventas sin impuestos"],
              ]}
            />
          </div>
          <div className="cloud-chart-grid">
            <Card className="cloud-card">
              <SectionTitle title="Día a día">
                Los días sin registros se distinguen de los días con ventas.
              </SectionTitle>
              <Series
                rows={data.daily}
                mode={chartMode}
                onSelect={(row) =>
                  onExplore({ view: "invoices", day: row.day })
                }
              />
            </Card>
            <Card className="cloud-card">
              <SectionTitle
                title={
                  showAllHours
                    ? "Horas con registros"
                    : "Horas con más facturas"
                }
                action={
                  <Button
                    variant="outline"
                    onClick={() => setShowAllHours(!showAllHours)}
                  >
                    {showAllHours ? "Ver principales" : "Ver todas"}
                  </Button>
                }
              >
                {showAllHours
                  ? "Todas las horas con registros."
                  : "Las primeras seis posiciones, incluidos los empates."}{" "}
                Totales sumados en las fechas seleccionadas; no son tiempos de
                preparación.
              </SectionTitle>
              <Series
                rows={hours}
                mode={chartMode}
                hourly
                onSelect={(row) =>
                  onExplore({ view: "invoices", hour: row.hour })
                }
              />
            </Card>
          </div>
          <div className="restaurant-finance-grid">
            <Card className="cloud-card">
              <SectionTitle
                eyebrow="LO QUE DEJA LA VENTA"
                title="De cada $100 vendidos sin impuestos"
              >
                Según los costos de productos registrados en Vendty.
              </SectionTitle>
              {insight.costShare !== null ? (
                <div className="restaurant-cost">
                  {insight.costShare >= 0 && insight.costShare <= 1 ? (
                    <div className="restaurant-cost-track" aria-hidden="true">
                      <span style={{ width: `${costWidth}%` }} />
                    </div>
                  ) : (
                    <p className="cloud-loss">
                      {insight.costShare > 1
                        ? "El costo de los productos supera las ventas sin impuestos."
                        : "El costo informado es negativo. Revisa ese dato antes de tomar decisiones."}
                    </p>
                  )}
                  <dl>
                    <div>
                      <dt>Costo de los productos</dt>
                      <dd>{percent(insight.costShare)}</dd>
                    </div>
                    <div>
                      <dt>Queda para otros gastos</dt>
                      <dd
                        className={
                          BigInt(data.totals.profit) < 0n ? "cloud-loss" : ""
                        }
                      >
                        {percent(insight.contributionShare)}
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <p className="cloud-card-note">
                  No se puede calcular esta proporción porque las ventas sin
                  impuestos son cero o negativas.
                </p>
              )}
              <div className="restaurant-money-flow">
                <div>
                  <span>Ventas sin impuestos</span>
                  <strong>{money(data.totals.net)}</strong>
                </div>
                <div>
                  <span>Menos costo de productos</span>
                  <strong>{money(data.totals.cost)}</strong>
                </div>
                <div>
                  <span>Queda antes de otros gastos</span>
                  <strong
                    className={
                      BigInt(data.totals.profit) < 0n ? "cloud-loss" : undefined
                    }
                  >
                    {money(data.totals.profit)}
                  </strong>
                </div>
              </div>
              <p className="cloud-card-note">
                Falta descontar nómina, arriendo, comisiones y otros gastos.{" "}
                {insight.costReviewProducts.length > 0 &&
                  `${insight.costReviewProducts.length} productos tienen costo cero o negativo: verifica ese dato antes de tomar decisiones.`}
              </p>
            </Card>
            <Card className="cloud-card restaurant-priorities">
              <SectionTitle
                eyebrow="DÓNDE PONER LA ATENCIÓN"
                title="En qué enfocarte"
              />
              <div className="restaurant-signal-grid">
                <section>
                  <Clock3 aria-hidden="true" />
                  <div className="restaurant-signal-content">
                    <h3>
                      {filters.hour
                        ? "Estás mirando una sola hora"
                        : "La hora con más facturas"}
                    </h3>
                    <strong>
                      {filters.hour
                        ? `${filters.hour}:00–${filters.hour}:59`
                        : peak
                          ? `${peak.hour}:00–${peak.hour}:59`
                          : "Sin registros"}
                    </strong>
                    <p>
                      {filters.hour
                        ? "Quita el filtro de hora para comparar los momentos del día."
                        : peak
                          ? `${number(peak.count)} facturas (${percent(insight.peakShare)} del período). ${
                              insight.peakHours.length > 1
                                ? `Comparte el primer lugar con ${insight.peakHours
                                    .slice(1)
                                    .map((row) => `${row.hour}:00`)
                                    .join(", ")}.`
                                : "Revisa la preparación de productos para esa franja."
                            }`
                          : "No hay horas con ventas registradas."}
                    </p>
                    {peak && (
                      <Button
                        variant="outline"
                        onClick={() =>
                          onExplore({ view: "invoices", hour: peak.hour })
                        }
                      >
                        Ver esas facturas
                      </Button>
                    )}
                  </div>
                </section>
                <section
                  className={
                    data.lossCount > 0 ? "restaurant-signal-warning" : undefined
                  }
                >
                  <CircleAlert aria-hidden="true" />
                  <div className="restaurant-signal-content">
                    <h3>Ventas que conviene revisar</h3>
                    <strong>{number(data.lossCount)} facturas</strong>
                    <p>
                      Su venta sin impuestos no cubre el costo informado de sus
                      productos. Representan el {percent(insight.lossFrequency)}{" "}
                      de las facturas.
                    </p>
                    <Button
                      variant="outline"
                      onClick={() => onExplore({ view: "invoices" })}
                    >
                      Abrir todas las facturas
                    </Button>
                  </div>
                </section>
                <section>
                  <Utensils aria-hidden="true" />
                  <div className="restaurant-signal-content">
                    <h3>Descuentos del período</h3>
                    <strong>{money(data.totals.discount)}</strong>
                    <p>
                      {number(data.discountedCount)} facturas con descuento (
                      {percent(insight.discountFrequency)}). Ya están
                      descontados de las ventas; no se restan de nuevo.
                    </p>
                    <span className="restaurant-hint">
                      Revisa su efecto junto al costo de los productos.
                    </span>
                  </div>
                </section>
              </div>
            </Card>
          </div>
          <ProductInsights
            data={data}
            onProduct={(product) =>
              onExplore({ view: "products", product: product.code })
            }
          />
          <BasketInsight
            data={data}
            onExplore={() => onExplore({ view: "baskets" })}
          />
          <details className="restaurant-details restaurant-limits">
            <summary>
              <Info aria-hidden="true" />
              Lo que este reporte todavía no cuenta
            </summary>
            <div className="restaurant-limits-body">
              <div>
                <h3>Vender más no siempre es ganar más</h3>
                <p>
                  Para conocer la ganancia final faltan los gastos del negocio y
                  las comisiones de domicilios y pagos.
                </p>
                <h3>También falta conocer la operación</h3>
                <p>
                  Este reporte no indica desperdicio de comida, horas del equipo
                  ni tiempo de preparación. No calculamos esos resultados con
                  datos de ventas.
                </p>
              </div>
            </div>
          </details>
          <details className="restaurant-details">
            <summary>Ver impuestos, pagos y otros detalles del período</summary>
            <div className="restaurant-detail-grid">
              <div>
                <span>Ventas con impuestos</span>
                <strong>{money(data.totals.gross)}</strong>
              </div>
              <div>
                <span>Impuestos informados</span>
                <strong>{money(data.totals.tax)}</strong>
              </div>
              <div>
                <span>Promedio por factura sin impuestos</span>
                <strong>{money(insight.netAverage)}</strong>
              </div>
              <div>
                <span>Unidades informadas como devueltas</span>
                <strong>{quantity(data.totals.returned)}</strong>
              </div>
              <div>
                <span>Unidades informadas</span>
                <strong>{quantity(data.totals.quantity)}</strong>
              </div>
              <div>
                <span>Valor central de las facturas, con impuestos</span>
                <strong>{money(data.median)}</strong>
                <span>
                  Al ordenar las facturas por valor, este es el punto medio.
                </span>
              </div>
              <div>
                <span>Facturas con consumo de empleados</span>
                <strong>{number(data.internalCount)}</strong>
              </div>
              <div>
                <span>Facturas con varios medios de pago</span>
                <strong>{number(data.mixedCount)}</strong>
              </div>
            </div>
            <h3>Venta con impuestos por etiqueta de pago</h3>
            {data.payments.map((payment) => (
              <div className="restaurant-payment" key={payment.key}>
                <span>
                  {payment.label} · {number(payment.invoiceCount)} facturas
                </span>
                <strong>{money(payment.gross)}</strong>
              </div>
            ))}
            <p>
              Los pagos mixtos conservan su combinación. RAPPI es una etiqueta
              del reporte: su venta no indica el dinero recibido después de
              comisiones. Propinas no incluidas; no se restan devoluciones otra
              vez.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
