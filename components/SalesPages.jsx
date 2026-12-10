"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "../convex/_generated/api";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect } from "./ui/native-select";
import { TableRow, TableCell } from "./ui/table";
import {
  integer,
  margin,
  percentage,
  Table,
  Notice,
  Empty,
  CloudBoundary,
} from "./CloudUi.jsx";
import PageHeading from "./PageHeading.jsx";
import { useBusiness } from "./BusinessContext.jsx";
import {
  useRouteSearchParams,
  replaceRouteQuery,
} from "./useRouteSearchParams";
import {
  salesNavigation,
  salesHref,
  sectionPaths,
} from "../lib/sales-navigation.mjs";
import {
  formatQuantity,
  formatMoney as money,
} from "../lib/analytics-display.mjs";
import { addDays } from "../lib/vendty-schedule.mjs";
import { isLongSalesRange } from "../lib/sales-report-range.mjs";
import { useSalesReport } from "./useSalesReport";
import { sortProductRows } from "../lib/product-sort.mjs";
import SummaryToolbar from "./SummaryToolbar.jsx";
import ProductOverview from "./ProductOverview.jsx";
import ProductHourlyAnalysis from "./ProductHourlyAnalysis.jsx";
import ProductOpportunityInsights from "./ProductInsights.jsx";
import RestaurantOverview, {
  RestaurantMetrics,
  RestaurantLoading,
  ProductInsights,
  BasketInsight,
} from "./RestaurantOverview.jsx";
const viewHeadings = {
  summary: "Resumen",
  products: "Productos",
  baskets: "Compras conjuntas",
  invoices: "Facturas",
  imports: "Reportes",
  connections: "Conexiones",
  inventory: "Inventario",
};

function SalesReport({ view, children }) {
  const { business } = useBusiness();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useRouteSearchParams();
  const navigation = salesNavigation(searchParams);
  const productFocus = navigation.product;
  const updateFilters = (changes) => {
    const href = salesHref(pathname, window.location.search, {
      invoice: "",
      ...changes,
    });
    replaceRouteQuery(href);
  };
  const range = { from: navigation.from, to: navigation.to };
  const selection = {
    hour: navigation.hour,
    warehouse: navigation.warehouse,
    payment: navigation.payment,
    scope: navigation.scope,
  };
  const filters = {
    ...selection,
    from:
      range.from ||
      (business.to
        ? [business.from || "", addDays(business.to, -6)].sort().at(-1)
        : ""),
    to: range.to || business.to || "",
  };
  const hasRange = Boolean(
    filters.from && filters.to && filters.from <= filters.to,
  );
  const summaryOptions = {
    interval:
      navigation.interval || (isLongSalesRange(filters) ? "month" : "day"),
    comparison: navigation.comparison,
    breakdown: navigation.breakdown,
  };
  const report = useSalesReport({
    business,
    filters,
    options: summaryOptions,
    view,
    enabled: hasRange,
  });
  const { dashboard } = report;
  const resetFilters = () => {
    updateFilters({
      from: "",
      to: "",
      hour: "",
      warehouse: "",
      payment: "",
      scope: "all",
      product: "",
    });
  };
  const explore = ({
    view: nextView,
    day,
    from,
    to,
    hour,
    warehouse,
    payment,
    product,
    reset,
  }) => {
    router.push(
      salesHref(sectionPaths[nextView || view], searchParams, {
        ...(reset
          ? {
              from: "",
              to: "",
              hour: "",
              warehouse: "",
              payment: "",
              scope: "all",
            }
          : {}),
        ...(day
          ? { from: day, to: day }
          : from !== undefined && to !== undefined
            ? { from, to }
            : {}),
        ...(hour !== undefined ? { hour } : {}),
        ...(warehouse !== undefined ? { warehouse } : {}),
        ...(payment !== undefined ? { payment } : {}),
        product: product || "",
        invoice: "",
      }),
    );
  };
  return (
    <>
      <PageHeading title={viewHeadings[view]} />
      <>
        <SummaryToolbar
          annualPresets
          historical={report.historical}
          filters={filters}
          selection={selection}
          options={view === "summary" ? summaryOptions : undefined}
          business={business}
          dashboard={dashboard}
          onRangeChange={updateFilters}
          onSelectionChange={(key, value) => updateFilters({ [key]: value })}
          onOptionsChange={(key, value) => updateFilters({ [key]: value })}
          onReset={resetFilters}
        />
        <p
          className="sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {report.historical && !dashboard
            ? ""
            : hasRange && dashboard === undefined
              ? "Estamos preparando el análisis del período seleccionado."
              : dashboard?.error
                ? "No se pudo consultar este período. Acorta las fechas e inténtalo de nuevo."
                : dashboard
                  ? `${dashboard.invoiceCount ?? dashboard.count} facturas registradas. Resultados actualizados.`
                  : "Selecciona un período para ver los resultados."}
        </p>
        {report.historical && (
          <Card className="cloud-card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status">
                {report.stale
                  ? "Las ventas se actualizaron. Vuelve a calcular el reporte."
                  : report.loading
                    ? "Calculando el reporte con los filtros seleccionados…"
                    : report.calculated
                      ? "Reporte calculado."
                      : report.comparisonOverflow
                        ? "Calcula el reporte para incluir el período anterior."
                        : "Calcula el reporte de este período."}
              </p>
              <Button
                type="button"
                disabled={report.loading}
                onClick={report.calculate}
              >
                {report.loading
                  ? "Calculando…"
                  : report.calculated || report.stale
                    ? "Actualizar reporte"
                    : "Calcular reporte"}
              </Button>
            </div>
            {report.error && <Notice kind="error">{report.error}</Notice>}
          </Card>
        )}
        {!hasRange ? (
          <Card className="cloud-card">
            <Empty title="Aún no hay ventas">
              Importa un reporte de Transacciones o conecta Vendty desde
              Conexiones.
            </Empty>
          </Card>
        ) : report.historical && !dashboard ? null : dashboard === undefined ? (
          <RestaurantLoading />
        ) : dashboard.error ? (
          <Card className="cloud-card cloud-query-error">
            <Notice kind="warning">{dashboard.error}</Notice>
            <p>Prueba con un período más corto.</p>
          </Card>
        ) : (
          <>
            <div
              className="cloud-data-status"
              id="analysis-results"
              tabIndex={-1}
              role="status"
            >
              <span>
                {integer.format(dashboard.invoiceCount ?? dashboard.count ?? 0)}{" "}
                facturas seleccionadas · {filters.from} al {filters.to}
              </span>
              <span>Valores en COP</span>
            </div>
            {view !== "summary" && (
              <RestaurantMetrics data={dashboard} view={view} />
            )}
            {children({
              dashboard,
              report,
              summaryOptions,
              filters,
              explore,
              productFocus,
            })}
          </>
        )}
        {view === "invoices" && hasRange && (
          <Invoices
            key={JSON.stringify([filters, business.revision])}
            businessId={business._id}
            filters={filters}
          />
        )}
        {dashboard && !dashboard.error && (
          <details className="cloud-method-note">
            <summary className="cursor-pointer">Sobre estos datos</summary>
            <p>
              Las fechas sin reportes no equivalen a ventas en cero. La utilidad
              bruta no descuenta gastos operativos ni comisiones.
            </p>
            {typeof dashboard.coverage === "string" && (
              <p>{dashboard.coverage}</p>
            )}
          </details>
        )}
      </>
    </>
  );
}

export function SummaryScreen() {
  return (
    <SalesReport view="summary">
      {({ dashboard, report, summaryOptions, filters, explore }) => (
        <RestaurantOverview
          previous={report.previous}
          summaryOptions={summaryOptions}
          data={dashboard}
          filters={filters}
          onExplore={explore}
        />
      )}
    </SalesReport>
  );
}

export function ProductsScreen() {
  return (
    <SalesReport view="products">
      {({ dashboard, productFocus }) => (
        <Products data={dashboard} selectedProduct={productFocus} />
      )}
    </SalesReport>
  );
}

export function BasketsScreen() {
  return (
    <SalesReport view="baskets">
      {({ dashboard }) => <Baskets data={dashboard} />}
    </SalesReport>
  );
}

export function InvoicesScreen() {
  return <SalesReport view="invoices">{() => null}</SalesReport>;
}

function GroupTable({ rows, label = "Grupo", sort, onSort }) {
  return (
    <Table
      sort={sort}
      onSort={onSort}
      sortKeys={[
        "name",
        "quantity",
        "net",
        "cost",
        "profit",
        "margin",
        "invoiceCount",
      ]}
      headers={[
        label,
        "Unidades",
        "Venta sin impuesto",
        "Costo",
        "Utilidad bruta",
        "Margen",
        "Facturas que lo incluyen",
      ]}
    >
      {rows.map((row, index) => (
        <TableRow key={`${row.key ?? row.name ?? row.label}-${index}`}>
          <TableCell className="cloud-text-cell">
            {row.label ?? row.name ?? row.key}
            {row.key && row.key !== (row.label ?? row.name) && (
              <small>{row.key}</small>
            )}
          </TableCell>
          <TableCell>{formatQuantity(row.quantity ?? 0)}</TableCell>
          <TableCell>{money(row.net)}</TableCell>
          <TableCell>{money(row.cost)}</TableCell>
          <TableCell
            className={
              BigInt(row.profit ?? "0") < 0n
                ? "cloud-loss"
                : BigInt(row.profit ?? "0") > 0n
                  ? "cloud-gain"
                  : ""
            }
          >
            {money(row.profit)}
          </TableCell>
          <TableCell>{margin(row.profit, row.net)}</TableCell>
          <TableCell>
            {integer.format(row.invoiceCount ?? row.count ?? 0)}
          </TableCell>
        </TableRow>
      ))}
    </Table>
  );
}

function Products({ data, selectedProduct = "" }) {
  const [group, setGroup] = useState("products");
  const [search, setSearch] = useState("");
  const router = useRouter();
  const searchParams = useRouteSearchParams();
  const setSelectedProduct = (product, replace = false) => {
    const href = salesHref("/products", searchParams, { product });
    if (replace) replaceRouteQuery(href);
    else router.push(href, { scroll: false });
  };
  const detailTitle = useRef(null);
  const selectProduct = (product) => {
    setSelectedProduct(product.code);
    setSearch("");
    setGroup("products");
  };
  useEffect(() => {
    if (selectedProduct) {
      setGroup("products");
      setSearch("");
      detailTitle.current?.focus();
    }
  }, [selectedProduct]);
  const [sort, setSort] = useState({ key: "net", direction: "desc" });
  const entries = sortProductRows(
    (data[group] ?? []).filter((row) =>
      selectedProduct && group === "products"
        ? (row.code ?? row.key) === selectedProduct
        : `${row.label ?? row.name ?? ""} ${row.key ?? row.code ?? ""}`
            .toLocaleLowerCase("es")
            .includes(search.toLocaleLowerCase("es")),
    ),
    sort,
  );
  return (
    <>
      <ProductOverview data={data} onProduct={selectProduct} />
      <ProductHourlyAnalysis
        rows={data.productHourly}
        onProduct={selectProduct}
      />
      <ProductInsights data={data} onProduct={selectProduct} />
      <ProductOpportunityInsights data={data} onProduct={selectProduct} />
      <Card className="cloud-card">
        <div className="cloud-section-title">
          <div>
            <h2 ref={detailTitle} id="product-detail" tabIndex={-1}>
              Detalle de productos
            </h2>
            <p>
              Consulta las ventas y la utilidad por producto, categoría o
              proveedor. Una factura puede aparecer en varios grupos si contiene
              productos de cada uno.
            </p>
          </div>
        </div>
        <div className="cloud-controls">
          <Label>
            Agrupar por
            <NativeSelect
              value={group}
              onChange={(e) => {
                setGroup(e.target.value);
                setSelectedProduct("", true);
              }}
            >
              <option value="products">Producto</option>
              <option value="categories">Categoría</option>
              <option value="suppliers">Proveedor</option>
            </NativeSelect>
          </Label>
          <Label className="cloud-grow">
            Buscar
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSelectedProduct("", true);
              }}
              placeholder="Nombre o código"
            />
          </Label>
          <Label>
            Ordenar por
            <NativeSelect
              value={sort.key}
              onChange={(e) =>
                setSort({ key: e.target.value, direction: "desc" })
              }
            >
              <option value="net">Venta sin impuestos</option>
              <option value="profit">Utilidad bruta</option>
              <option value="name">Nombre</option>
              <option value="quantity">Unidades</option>
              <option value="cost">Costo</option>
              <option value="margin">Margen</option>
              <option value="invoiceCount">Facturas</option>
            </NativeSelect>
          </Label>
        </div>
        {selectedProduct && (
          <div className="cloud-controls">
            <span>
              Mostrando el producto seleccionado:{" "}
              {entries[0]?.name ?? selectedProduct}.
            </span>
            <Button variant="outline" onClick={() => setSelectedProduct("")}>
              Ver todos los productos
            </Button>
          </div>
        )}
        {entries.length ? (
          <GroupTable
            sort={sort}
            onSort={setSort}
            rows={entries}
            label={
              group === "products"
                ? "Producto / código"
                : group === "categories"
                  ? "Categoría"
                  : "Proveedor"
            }
          />
        ) : (
          <Empty title="No hay coincidencias">
            Prueba otro nombre o cambia los filtros.
          </Empty>
        )}
      </Card>
    </>
  );
}

function Baskets({ data }) {
  return (
    <>
      <BasketInsight data={data} />
      <Card className="cloud-card">
        <div className="cloud-section-title">
          <div>
            <h2>Productos que se venden juntos</h2>
            <p>Cada pareja cuenta una vez por factura.</p>
          </div>
        </div>
        {data.baskets?.length ? (
          <Table
            headers={[
              "Pareja de productos",
              "Facturas con ambos",
              "% de todas las facturas",
              "% de compras de A con B",
              "% de compras de B con A",
            ]}
          >
            {data.baskets.map((pair, index) => (
              <TableRow key={pair.key ?? pair.codes?.join("|") ?? index}>
                <TableCell className="cloud-text-cell">
                  {(pair.labels ?? pair.names ?? pair.codes ?? []).join(" + ")}
                </TableCell>
                <TableCell>
                  {integer.format(pair.count ?? pair.invoiceCount ?? 0)}
                </TableCell>
                <TableCell>{percentage(pair.support)}</TableCell>
                <TableCell>{percentage(pair.aToB)}</TableCell>
                <TableCell>{percentage(pair.bToA)}</TableCell>
              </TableRow>
            ))}
          </Table>
        ) : (
          <Empty title="Sin parejas para esta selección">
            Las facturas deben contener al menos dos productos distintos.
          </Empty>
        )}
        <p className="cloud-card-note">
          A es el primer producto y B el segundo. «A con B» indica qué
          porcentaje de las facturas con A incluye B.
        </p>
      </Card>
    </>
  );
}

function InvoiceDetail({ businessId, selected }) {
  const detail = useQuery(
    api.analytics.invoice,
    selected ? { businessId, invoiceId: selected } : "skip",
  );
  return (
    <>
      {detail === undefined ? (
        <p role="status">Cargando detalle…</p>
      ) : !detail ? (
        <Notice>No se encontró esta factura en los datos actuales.</Notice>
      ) : (
        <>
          <h4>{detail.summary.number}</h4>
          <p>
            {detail.summary.timestamp} · {detail.summary.warehouse} ·{" "}
            {detail.summary.payment}
          </p>
          <p>
            <strong>{money(detail.summary.gross)}</strong> con impuestos ·
            Utilidad bruta {money(detail.summary.profit)}
          </p>
          {detail.lines ? (
            <Table
              headers={[
                "Fila del Excel",
                "Producto",
                "Cantidad",
                "Venta sin impuestos",
                "Impuesto",
                "Total",
                "Costo",
              ]}
            >
              {detail.lines.map((line, index) => (
                <TableRow key={`${line.sourceRow}-${index}`}>
                  <TableCell>{line.sourceRow}</TableCell>
                  <TableCell className="cloud-text-cell">
                    {line.product}
                    <small>{line.code}</small>
                  </TableCell>
                  <TableCell>{formatQuantity(line.quantity)}</TableCell>
                  <TableCell>{money(line.net)}</TableCell>
                  <TableCell>{money(line.tax)}</TableCell>
                  <TableCell>{money(line.gross)}</TableCell>
                  <TableCell>{money(line.cost)}</TableCell>
                </TableRow>
              ))}
            </Table>
          ) : (
            <Notice>
              El detalle de esta factura está archivado. Su resumen sigue
              incluido en las métricas y el archivo original está disponible en
              Reportes.
            </Notice>
          )}
        </>
      )}
    </>
  );
}

function Invoices({ businessId, filters }) {
  const [cursors, setCursors] = useState([undefined]);
  const router = useRouter();
  const searchParams = useRouteSearchParams();
  const selected = salesNavigation(searchParams).invoice;
  const setSelected = (invoice) =>
    router.push(salesHref("/invoices", searchParams, { invoice }), {
      scroll: false,
    });
  const cursor = cursors.at(-1);
  const result = useQuery(api.analytics.invoices, {
    businessId,
    ...filters,
    ...(cursor ? { cursor } : {}),
  });
  return (
    <Card className="cloud-card">
      <div className="cloud-section-title">
        <div>
          <h2>Detalle de facturas</h2>
          <p>Selecciona una factura para ver sus productos.</p>
        </div>
      </div>
      {selected && (
        <section className="cloud-invoice-detail">
          <div className="cloud-section-title">
            <h3>Detalle de factura</h3>
            <Button variant="outline" onClick={() => setSelected("")}>
              Cerrar detalle
            </Button>
          </div>
          <CloudBoundary
            key={selected}
            fallback={
              <Notice>
                No se pudo abrir esta factura. Cierra el detalle y selecciona
                otra factura.
              </Notice>
            }
          >
            <InvoiceDetail businessId={businessId} selected={selected} />
          </CloudBoundary>
        </section>
      )}
      {result === undefined ? (
        <div className="cloud-empty" role="status">
          Consultando facturas…
        </div>
      ) : result.page.length ? (
        <>
          <Table
            headers={[
              "Factura",
              "Fecha y hora",
              "Almacén",
              "Pago",
              "Unidades",
              "Venta con impuestos",
              "Utilidad bruta",
              "Detalle",
            ]}
          >
            {result.page.map((invoice) => (
              <TableRow key={invoice._id}>
                <TableCell>
                  <Button
                    variant="link"
                    className="cloud-text-button"
                    onClick={() => setSelected(invoice._id)}
                  >
                    {invoice.number}
                  </Button>
                </TableCell>
                <TableCell>{invoice.timestamp}</TableCell>
                <TableCell>{invoice.warehouse}</TableCell>
                <TableCell>{invoice.payment}</TableCell>
                <TableCell>{formatQuantity(invoice.quantity)}</TableCell>
                <TableCell>{money(invoice.gross)}</TableCell>
                <TableCell
                  className={
                    BigInt(invoice.profit ?? "0") < 0n
                      ? "cloud-loss"
                      : BigInt(invoice.profit ?? "0") > 0n
                        ? "cloud-gain"
                        : ""
                  }
                >
                  {money(invoice.profit)}
                </TableCell>
                <TableCell>
                  {invoice.hasDetails ? "Disponible" : "Archivado"}
                </TableCell>
              </TableRow>
            ))}
          </Table>
          <div className="cloud-pagination">
            <Button
              variant="outline"
              disabled={cursors.length === 1}
              onClick={() => setCursors((previous) => previous.slice(0, -1))}
            >
              Anterior
            </Button>
            <span>Página {cursors.length}</span>
            <Button
              variant="outline"
              disabled={!result.cursor}
              onClick={() =>
                setCursors((previous) => [...previous, result.cursor])
              }
            >
              Siguiente
            </Button>
          </div>
        </>
      ) : (
        <Empty title="No hay facturas en este período" />
      )}
    </Card>
  );
}
