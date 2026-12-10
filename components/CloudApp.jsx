"use client";
import {
  useRouteSearchParams,
  replaceRouteQuery,
} from "./useRouteSearchParams";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Card } from "@/components/ui/card";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Table as UITable,
  TableRow,
  TableCell,
  TableHead,
  TableHeader,
  TableBody,
} from "@/components/ui/table";

import {
  Activity,
  Component,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { signInHref } from "../lib/auth-return.mjs";
import { usePathname, useRouter } from "next/navigation";
import {
  salesNavigation,
  workspaceHref,
  workspaceRoute,
  workspaceRoutes,
} from "../lib/workspace-navigation.mjs";
import {
  formatQuantity,
  formatMoney as money,
} from "../lib/analytics-display.mjs";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "../convex/_generated/api";
import PasswordSettings from "./PasswordSettings.jsx";
import VendtyConnection from "./VendtyConnection.jsx";
import InventoryPurchases from "./InventoryPurchases.jsx";
import ProductSortHeader from "./ProductSortHeader.jsx";
import { sortProductRows } from "../lib/product-sort.mjs";
import SummaryToolbar from "./SummaryToolbar.jsx";
import ProductOverview from "./ProductOverview.jsx";
import ProductHourlyAnalysis from "./ProductHourlyAnalysis.jsx";
import ProductOpportunityInsights from "./ProductInsights.jsx";
import { addDays } from "../lib/vendty-schedule.mjs";
import { isLongSalesRange } from "../lib/sales-report-range.mjs";
import { useSalesReport } from "./useSalesReport";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import RestaurantOverview, {
  RestaurantMetrics,
  RestaurantLoading,
  ProductInsights,
  BasketInsight,
} from "./RestaurantOverview.jsx";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChartNoAxesCombined,
  ChartColumn,
  Boxes,
  ShoppingBasket,
  ReceiptText,
  Files,
  Plug,
  Upload,
  LogOut,
  Info,
  TriangleAlert,
  FileSpreadsheet,
  Menu,
} from "lucide-react";

const integer = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const statuses = {
  pending: "Pendiente",
  uploading: "Subiendo archivo",
  uploaded: "Recibido",
  queued: "En espera",
  cleaning: "Preparando reintento",
  processing: "Preparando datos",
  validating: "Comprobando datos",
  published: "Disponible en el análisis",
  completed: "Disponible en el análisis",
  duplicate: "Ya importado",
  failed: "Falló la importación",
  quarantined: "Requiere revisión",
  conflict: "Facturas con cambios por revisar",
  superseded: "Reemplazado",
};
const gmailStatuses = {
  connected: "Conectado",
  syncing: "Buscando correos",
  reconnect: "Necesita renovar el permiso de Gmail",
  error: "Revisar conexión",
};
const navigationGroups = [
  {
    label: "Datos",
    views: [
      ["summary", "Resumen"],
      ["products", "Productos"],
      ["baskets", "Compras conjuntas"],
      ["invoices", "Facturas"],
      ["inventory", "Inventario"],
    ],
  },
  {
    label: "Configuración",
    views: [
      ["imports", "Reportes"],
      ["connections", "Conexiones"],
    ],
  },
];
const viewIcons = {
  summary: ChartColumn,
  products: Boxes,
  baskets: ShoppingBasket,
  invoices: ReceiptText,
  imports: Files,
  inventory: Boxes,
  connections: Plug,
};
const viewHeadings = {
  summary: "Resumen",
  products: "Productos",
  baskets: "Compras conjuntas",
  invoices: "Facturas",
  imports: "Reportes",
  connections: "Conexiones",
  inventory: "Inventario",
};

function margin(profit, net) {
  const denominator = BigInt(net ?? "0");
  if (denominator <= 0n) return "No disponible";
  const numerator = BigInt(profit ?? "0");
  const hundredths = (numerator * 10000n) / denominator;
  return `${hundredths < 0n ? "-" : ""}${hundredths < 0n ? -hundredths / 100n : hundredths / 100n},${String((hundredths < 0n ? -hundredths : hundredths) % 100n).padStart(2, "0")} %`;
}
function percentage(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${integer.format(value * 100)} %`
    : "No disponible";
}
function dateTime(value) {
  return value
    ? new Intl.DateTimeFormat("es-CO", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/Bogota",
      }).format(new Date(value))
    : "Todavía no se ha actualizado";
}
function errorText(error, fallback) {
  return typeof error?.data === "string" ? error.data : fallback;
}
function Status({ value }) {
  return (
    <Badge variant="secondary" className={`cloud-status cloud-status-${value}`}>
      {statuses[value] ?? value}
    </Badge>
  );
}
function Notice({ children, kind = "notice" }) {
  const Icon = kind === "notice" ? Info : TriangleAlert;
  return (
    <Alert
      className={`cloud-${kind}`}
      variant={kind === "error" ? "destructive" : "default"}
      role={kind === "error" ? "alert" : "status"}
    >
      <Icon aria-hidden="true" />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
function Empty({ title, children }) {
  return (
    <div className="cloud-empty">
      <div className="mx-auto mb-5 flex size-12 items-center justify-center rounded-xl border bg-muted">
        <ChartNoAxesCombined
          className="size-5 text-muted-foreground"
          aria-hidden="true"
        />
      </div>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}
function Loading({ children }) {
  return (
    <Card className="cloud-card p-6!" role="status">
      <span className="mb-5 text-sm text-muted-foreground">{children}</span>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" aria-hidden="true">
        {[0, 1, 2, 3].map((key) => (
          <div className="space-y-3" key={key}>
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    </Card>
  );
}
function Table({ headers, children, sort, onSort, sortKeys }) {
  return (
    <div className="cloud-tablewrap">
      <UITable>
        <TableHeader>
          <TableRow>
            {headers.map((h, index) =>
              sortKeys ? (
                <ProductSortHeader
                  key={h}
                  column={sortKeys[index]}
                  sort={sort}
                  onSort={onSort}
                >
                  {h}
                </ProductSortHeader>
              ) : (
                <TableHead key={h} scope="col">
                  {h}
                </TableHead>
              ),
            )}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </UITable>
    </div>
  );
}
class CloudBoundary extends Component {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error
      ? this.props.fallback || (
          <main className="cloud-shell">
            <Card className="cloud-card cloud-empty" role="alert">
              <h1>No se pudo cargar el espacio de trabajo</h1>
              <p>
                La conexión no está disponible o tu sesión ha vencido. Vuelve a
                cargar para intentarlo de nuevo.
              </p>
              <Button
                variant="default"
                className="cloud-primary"
                onClick={() => window.location.reload()}
              >
                Volver a cargar
              </Button>
              <a className="cloud-link" href="/signin">
                Ir al inicio de sesión
              </a>
            </Card>
          </main>
        )
      : this.props.children;
  }
}

const WorkspaceContext = createContext(null);

export default function CloudApp({ children }) {
  return (
    <CloudBoundary>
      <WorkspaceEntry>{children}</WorkspaceEntry>
    </CloudBoundary>
  );
}

function WorkspaceEntry({ children }) {
  const pathname = usePathname();
  const searchParams = useRouteSearchParams();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const business = useQuery(
    api.businesses.current,
    isAuthenticated ? {} : "skip",
  );
  const settings = useQuery(api.settings.status, {});
  if (
    isLoading ||
    (isAuthenticated && (business === undefined || settings === undefined))
  )
    return (
      <main className="cloud-shell">
        <Card className="cloud-card cloud-empty" role="status">
          <span className="cloud-eyebrow">SABROSITAS</span>
          <h1>Abriendo tu espacio…</h1>
        </Card>
      </main>
    );
  if (!isAuthenticated)
    return (
      <main className="cloud-shell">
        <Card className="cloud-card cloud-empty">
          <h1>Tu sesión ha finalizado</h1>
          <Link
            className="cloud-link"
            href={signInHref(`${pathname}?${searchParams}`)}
          >
            Iniciar sesión
          </Link>
        </Card>
      </main>
    );
  return business ? (
    <Workspace key={business._id} business={business} settings={settings}>
      {children}
    </Workspace>
  ) : (
    <CreateBusiness />
  );
}

function CreateBusiness() {
  const create = useMutation(api.businesses.create);
  const { signOut } = useAuthActions();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await create({ name: name.trim() });
    } catch (error) {
      setError(
        errorText(error, "No se pudo crear el espacio. Inténtalo de nuevo."),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="cloud-shell cloud-onboarding">
      <Card className="cloud-card">
        <h1>Agrega tu negocio</h1>
        <form onSubmit={submit}>
          <Label>
            Nombre del negocio
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              minLength={2}
              maxLength={100}
              required
              autoComplete="organization"
              placeholder="Ej. Sabrositas"
            />
          </Label>
          <Button
            variant="default"
            className="cloud-primary"
            disabled={busy || name.trim().length < 2}
          >
            {busy ? "Guardando…" : "Guardar negocio"}
          </Button>
        </form>
        {error && <Notice kind="error">{error}</Notice>}
        <Button
          variant="link"
          className="cloud-text-button"
          onClick={() => void signOut()}
        >
          Cerrar sesión
        </Button>
      </Card>
    </main>
  );
}

function WorkspaceNavigation({ view, hrefFor, onSelect }) {
  return (
    <nav className="cloud-navigation" aria-label="Secciones del negocio">
      {navigationGroups.map((group) => (
        <div
          className="cloud-navigation-group"
          role="group"
          aria-label={group.label}
          key={group.label}
        >
          <span className="cloud-navigation-label" aria-hidden="true">
            {group.label}
          </span>
          {group.views.map(([key, label]) => {
            const Icon = viewIcons[key];
            return (
              <Button
                asChild
                key={key}
                variant="ghost"
                aria-current={view === key ? "page" : undefined}
                aria-controls="workspace-content"
              >
                <Link href={hrefFor(key)} onNavigate={onSelect}>
                  <Icon aria-hidden="true" />
                  {label}
                </Link>
              </Button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function Workspace({ business, settings, children }) {
  const { signOut } = useAuthActions();
  const localAccess = useQuery(api.settings.localReportAccess, {});
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useRouteSearchParams();
  const route = workspaceRoute(pathname);
  const view = route?.view;
  const navigation = salesNavigation(searchParams);
  const lastInventoryPath = useRef(workspaceRoutes.inventory);
  if (view === "inventory") lastInventoryPath.current = pathname;
  const hrefFor = (key) =>
    workspaceHref(
      key === "inventory" ? lastInventoryPath.current : workspaceRoutes[key],
      searchParams,
      {
        product: "",
        invoice: "",
      },
    );
  const updateFilters = (changes) => {
    const href = workspaceHref(pathname, window.location.search, {
      invoice: "",
      ...changes,
    });
    replaceRouteQuery(href);
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const focusAfterMenu = useRef(false);
  const productFocus = navigation.product;
  const focusResults = useRef(false);
  const range = { from: navigation.from, to: navigation.to };
  const selection = {
    hour: navigation.hour,
    warehouse: navigation.warehouse,
    payment: navigation.payment,
    scope: navigation.scope,
  };
  const [error, setError] = useState("");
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
  const analytical = ["summary", "products", "baskets", "invoices"].includes(
    view,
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
    enabled: hasRange && analytical,
  });
  const { dashboard } = report;
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname, searchParams]);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1051px)");
    const closeMenu = () => {
      focusAfterMenu.current = desktop.matches;
      setMobileMenuOpen(false);
    };
    desktop.addEventListener("change", closeMenu);
    return () => desktop.removeEventListener("change", closeMenu);
  }, []);
  useEffect(() => {
    if (focusResults.current && dashboard !== undefined) {
      document
        .getElementById(productFocus ? "product-detail" : "analysis-results")
        ?.focus();
      focusResults.current = false;
    }
  }, [dashboard, view, productFocus]);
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
    focusResults.current = true;
    router.push(
      workspaceHref(workspaceRoutes[nextView || view], searchParams, {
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
  async function logout() {
    try {
      await signOut();
      window.location.assign("/signin");
    } catch {
      setError("No se pudo cerrar la sesión. Inténtalo de nuevo.");
    }
  }
  const selectView = () => {
    if (mobileMenuOpen) {
      focusAfterMenu.current = true;
      setMobileMenuOpen(false);
    }
  };
  if (!route) return children;
  return (
    <WorkspaceContext.Provider
      value={{
        business,
        settings,
        view,
        productFocus,
        filters,
        selection,
        summaryOptions,
        hasRange,
        analytical,
        report,
        dashboard,
        updateFilters,
        resetFilters,
        explore,
      }}
    >
      <div className="cloud-app">
        <a className="cloud-skip-link" href="#workspace-content">
          Ir al contenido
        </a>
        <header className="cloud-topbar">
          <div className="cloud-brand-group">
            <Sheet
              open={mobileMenuOpen}
              onOpenChange={(open) => {
                if (open) focusAfterMenu.current = false;
                setMobileMenuOpen(open);
              }}
            >
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="cloud-menu-toggle"
                  aria-label="Abrir menú"
                >
                  <Menu aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="cloud-mobile-menu"
                onCloseAutoFocus={(event) => {
                  if (focusAfterMenu.current) {
                    event.preventDefault();
                    focusAfterMenu.current = false;
                    document.getElementById("workspace-content")?.focus();
                  }
                }}
              >
                <SheetHeader>
                  <SheetTitle>{business.name}</SheetTitle>
                  <SheetDescription>Secciones de tu negocio</SheetDescription>
                </SheetHeader>
                <WorkspaceNavigation
                  view={view}
                  hrefFor={hrefFor}
                  onSelect={selectView}
                />
              </SheetContent>
            </Sheet>
            <Link className="cloud-brand" href={hrefFor("summary")}>
              <span className="cloud-brand-mark" aria-hidden="true">
                <ChartNoAxesCombined className="size-6" />
              </span>
              <span>
                Sabrositas<small>Análisis de ventas</small>
              </span>
            </Link>
          </div>
          <div className="cloud-account">
            <span>{business.name}</span>
            <Button
              variant="outline"
              className="cloud-logout"
              aria-label="Cerrar sesión"
              onClick={logout}
            >
              <LogOut aria-hidden="true" />
              <span>Cerrar sesión</span>
            </Button>
          </div>
        </header>
        <div className="cloud-workspace">
          <aside className="cloud-sidebar">
            <div className="cloud-workspace-name">
              <span className="cloud-eyebrow">TU ESPACIO</span>
              <strong>{business.name}</strong>
            </div>
            <WorkspaceNavigation
              view={view}
              hrefFor={hrefFor}
              onSelect={selectView}
            />
          </aside>
          <main
            className="cloud-shell cloud-workspace-main"
            id="workspace-content"
            tabIndex={-1}
          >
            <div className="cloud-title-row">
              <div>
                <h1>{viewHeadings[view]}</h1>
              </div>
              <Button asChild variant="default" className="cloud-primary">
                <Link href={hrefFor("imports")}>
                  <Upload aria-hidden="true" />
                  Importar reporte
                </Link>
              </Button>
            </div>
            <div className="cloud-workspace-content">
              {error && <Notice kind="error">{error}</Notice>}
              {children}
              <Activity mode={view === "inventory" ? "visible" : "hidden"}>
                <InventoryPurchases
                  businessId={business._id}
                  view={route.inventoryView}
                />
              </Activity>
            </div>
            <footer className="cloud-footer">
              <span>
                {business.name} · {business.timezone || "America/Bogota"} ·
                Acceso privado
              </span>
              {localAccess && (
                <Link href="/local">Ver reporte local de referencia</Link>
              )}
            </footer>
          </main>
        </div>
      </div>
    </WorkspaceContext.Provider>
  );
}

export function WorkspaceContent() {
  const {
    business,
    settings,
    view,
    productFocus,
    filters,
    selection,
    summaryOptions,
    hasRange,
    analytical,
    report,
    dashboard,
    updateFilters,
    resetFilters,
    explore,
  } = useContext(WorkspaceContext);
  return (
    <>
      {analytical && (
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
          ) : report.historical && !dashboard ? null : dashboard ===
            undefined ? (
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
                  {integer.format(
                    dashboard.invoiceCount ?? dashboard.count ?? 0,
                  )}{" "}
                  facturas seleccionadas · {filters.from} al {filters.to}
                </span>
                <span>Valores en COP</span>
              </div>
              {view !== "summary" && (
                <RestaurantMetrics data={dashboard} view={view} />
              )}
              {view === "summary" && (
                <RestaurantOverview
                  previous={report.previous}
                  summaryOptions={summaryOptions}
                  data={dashboard}
                  filters={filters}
                  onExplore={explore}
                />
              )}
              {view === "products" && (
                <Products data={dashboard} selectedProduct={productFocus} />
              )}
              {view === "baskets" && <Baskets data={dashboard} />}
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
                Las fechas sin reportes no equivalen a ventas en cero. La
                utilidad bruta no descuenta gastos operativos ni comisiones.
              </p>
              {typeof dashboard.coverage === "string" && (
                <p>{dashboard.coverage}</p>
              )}
            </details>
          )}
        </>
      )}
      {view === "imports" && (
        <Imports businessId={business._id} settings={settings} />
      )}
      {view === "connections" && (
        <Connections businessId={business._id} settings={settings} />
      )}
    </>
  );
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
    const href = workspaceHref("/products", searchParams, { product });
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
    router.push(workspaceHref("/invoices", searchParams, { invoice }), {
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

function Imports({ businessId, settings }) {
  const imports = useQuery(api.imports.list, { businessId });
  const createUpload = useAction(api.storage.createUpload);
  const completeUpload = useAction(api.storage.completeUpload);
  const download = useAction(api.storage.download);
  const retry = useMutation(api.imports.retry);
  const approve = useMutation(api.imports.approveReplacement);
  const input = useRef(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [confirm, setConfirm] = useState("");
  async function upload(file) {
    if (!file || busy) return;
    setError("");
    setMessage("");
    if (!/\.xlsx$/i.test(file.name)) {
      setError("Selecciona un archivo Excel con extensión .xlsx.");
      return;
    }
    if (file.size > 20 * 1024 * 1024 || file.size === 0) {
      setError("El archivo debe tener contenido y ocupar como máximo 20 MB.");
      return;
    }
    setBusy("upload");
    try {
      setMessage("Preparando el envío del archivo…");
      const signed = await createUpload({
        businessId,
        filename: file.name,
        size: file.size,
      });
      const form = new FormData();
      Object.entries(signed.fields).forEach(([key, value]) =>
        form.append(key, value),
      );
      form.append("file", file);
      setMessage("Cargando archivo…");
      const response = await fetch(signed.url, { method: "POST", body: form });
      if (!response.ok) throw new Error("upload");
      setMessage("Verificando el archivo recibido…");
      await completeUpload({ importId: signed.importId });
      setMessage(
        "Archivo recibido. Estamos comprobando sus datos. Puedes seguir usando la aplicación y consultar su estado en el historial.",
      );
    } catch (error) {
      setError(
        errorText(
          error,
          "No se pudo completar la carga. Revisa la conexión e inténtalo de nuevo.",
        ),
      );
      setMessage("");
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  }
  async function run(id, operation) {
    setBusy(id);
    setError("");
    setMessage("");
    try {
      await operation();
    } catch (error) {
      setError(
        errorText(
          error,
          "No se pudo completar la operación. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <Card className="cloud-card cloud-upload-card">
        <div className="cloud-section-title">
          <div>
            <h2>Subir un reporte de ventas</h2>
            <p>Usa el Excel «Exportar facturas (Transacciones)» de Vendty.</p>
          </div>
          <Badge variant="secondary" className="cloud-file-type">
            XLSX · hasta 20 MB
          </Badge>
        </div>
        <div
          className={`cloud-dropzone ${dragging ? "is-dragging" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            if (settings.storageReady && !busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (settings.storageReady) void upload(event.dataTransfer.files[0]);
          }}
        >
          <div className="cloud-file-icon" aria-hidden="true">
            <FileSpreadsheet className="size-6" />
          </div>
          <p>Arrastra el archivo aquí o selecciónalo desde tu equipo.</p>
          <Input
            ref={input}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(event) => void upload(event.target.files?.[0])}
            className="cloud-visually-hidden"
            id="report-upload"
            disabled={Boolean(busy) || !settings.storageReady}
          />
          <Button
            variant="default"
            className="cloud-primary"
            onClick={() => input.current?.click()}
            disabled={Boolean(busy) || !settings.storageReady}
          >
            {busy === "upload" ? "Cargando…" : "Seleccionar archivo"}
          </Button>
        </div>
        {!settings.storageReady && (
          <Notice kind="warning">
            Aún no se pueden guardar archivos. Pide al administrador que
            habilite la carga de reportes.
          </Notice>
        )}
        {message && <Notice>{message}</Notice>}
        {error && <Notice kind="error">{error}</Notice>}
      </Card>
      <Card className="cloud-card">
        <div className="cloud-section-title">
          <div>
            <h2>Historial de importaciones</h2>
          </div>
        </div>
        {imports === undefined ? (
          <div className="cloud-empty" role="status">
            Consultando reportes…
          </div>
        ) : imports.length === 0 ? (
          <Empty title="Todavía no hay reportes">
            Sube un archivo para ver aquí su estado y las fechas de sus ventas.
          </Empty>
        ) : (
          <div className="cloud-import-list">
            {imports.map((file) => (
              <article className="cloud-import" key={file._id}>
                <div className="cloud-import-main">
                  <div>
                    <h3>{file.filename}</h3>
                    <p>
                      {dateTime(file.createdAt)}
                      {file.from ? ` · ${file.from} al ${file.to}` : ""}
                    </p>
                    {file.invoiceCount !== undefined && (
                      <p>
                        {integer.format(file.invoiceCount)} facturas ·{" "}
                        {integer.format(file.lineCount ?? 0)} filas de productos
                      </p>
                    )}
                  </div>
                  <Status value={file.status} />
                </div>
                {file.error && (
                  <div className="cloud-warning">{file.error}</div>
                )}
                <div className="cloud-import-actions">
                  <Button
                    variant="outline"
                    disabled={
                      Boolean(busy) ||
                      !settings.cloudfrontReady ||
                      file.status === "pending" ||
                      file.status === "uploading"
                    }
                    onClick={() =>
                      run(file._id, async () => {
                        const url = await download({ importId: file._id });
                        window.location.assign(url);
                      })
                    }
                  >
                    Descargar original
                  </Button>
                  {["failed", "quarantined", "conflict"].includes(
                    file.status,
                  ) && (
                    <Button
                      variant="outline"
                      disabled={Boolean(busy)}
                      onClick={() =>
                        run(file._id, () => retry({ importId: file._id }))
                      }
                    >
                      Reintentar
                    </Button>
                  )}
                  {file.status === "conflict" && (
                    <Button
                      variant="outline"
                      disabled={Boolean(busy)}
                      onClick={() => setConfirm(file._id)}
                    >
                      Revisar facturas con cambios
                    </Button>
                  )}
                </div>
                {confirm === file._id && (
                  <div
                    className="cloud-confirm"
                    role="group"
                    aria-label="Confirmar reemplazo de facturas"
                  >
                    <strong>
                      ¿Quieres usar los datos corregidos de este reporte?
                    </strong>
                    <p>
                      Algunas facturas ya existen con datos diferentes.
                      Comprueba que este archivo contiene las correcciones. Al
                      confirmar, se usarán estos datos y se recalcularán los
                      totales. Las demás facturas se conservarán.
                    </p>
                    <div>
                      <Button
                        variant="destructive"
                        disabled={Boolean(busy)}
                        onClick={() =>
                          run(file._id, async () => {
                            await approve({ importId: file._id });
                            setConfirm("");
                          })
                        }
                      >
                        Confirmar reemplazo
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={Boolean(busy)}
                        onClick={() => setConfirm("")}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

function Connections({ businessId, settings }) {
  const gmail = useQuery(api.gmail.status, { businessId });
  const connect = useAction(api.gmail.connect);
  const sync = useMutation(api.gmail.sync);
  const disconnect = useMutation(api.gmail.disconnect);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(false);
  async function run(operation) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await operation();
    } catch (error) {
      setError(
        errorText(
          error,
          "No se pudo completar la operación. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <VendtyConnection businessId={businessId} />
      <Card className="cloud-card">
        <div className="cloud-section-title">
          <div>
            <h2>Pedidos de inventario por Gmail</h2>
            <p>
              Importa pedidos de Sabrositas y facturas de bebidas de Dispapeles.
            </p>
            <p>Búsqueda automática: lunes, 8:00 a. m. (Colombia).</p>
          </div>
          <Badge
            variant="secondary"
            className={`cloud-status ${gmail?.status === "connected" ? "cloud-status-published" : ""}`}
          >
            {gmail === undefined
              ? "Consultando…"
              : gmail
                ? gmailStatuses[gmail.status] || "Estado no disponible"
                : "Sin conexión"}
          </Badge>
        </div>
        <div className="cloud-connection-body">
          {gmail === undefined ? (
            <p role="status">Consultando conexión…</p>
          ) : gmail ? (
            <>
              <dl className="cloud-details">
                <div>
                  <dt>Correo conectado</dt>
                  <dd>{gmail.email}</dd>
                </div>
                <div>
                  <dt>Última búsqueda de correos</dt>
                  <dd>{dateTime(gmail.lastSyncAt)}</dd>
                </div>
                <div>
                  <dt>Qué correos se revisan</dt>
                  <dd>
                    Correos de noreply@mailer.ww-api.com con asunto «Sabrositas
                    las arepas cuadradas Confirmación de pedido n°» seguido del
                    número de pedido. También facturas de
                    factura.electronica@dispapeles.com para INDUSTRIA NACIONAL
                    DE GASEOSAS (NIT 890903858), con el PDF dentro de un ZIP.
                  </dd>
                </div>
                <div>
                  <dt>Estado</dt>
                  <dd>
                    {gmailStatuses[gmail.status] || "Estado no disponible"}
                  </dd>
                </div>
              </dl>
              {gmail.lastError && (
                <Notice kind="warning">{gmail.lastError}</Notice>
              )}
              <div className="cloud-controls">
                <Button
                  variant="default"
                  className="cloud-primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await sync({ businessId });
                      setMessage(
                        "Búsqueda solicitada. Revisa los resultados en Inventario.",
                      );
                    })
                  }
                >
                  Buscar correos ahora
                </Button>
                <Button
                  variant="outline"
                  disabled={busy || !settings.gmailReady}
                  onClick={() =>
                    run(async () => {
                      window.location.assign(await connect({ businessId }));
                    })
                  }
                >
                  Renovar conexión
                </Button>
                <Button
                  variant="destructive-outline"
                  disabled={busy}
                  onClick={() => setConfirm(true)}
                >
                  Desconectar
                </Button>
              </div>
              {confirm && (
                <div className="cloud-confirm">
                  <strong>¿Desconectar este correo?</strong>
                  <p>
                    Se detendrán las nuevas importaciones. Los reportes ya
                    importados se conservarán.
                  </p>
                  <Button
                    variant="destructive"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await disconnect({ businessId });
                        setConfirm(false);
                      })
                    }
                  >
                    Confirmar desconexión
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setConfirm(false)}
                  >
                    Cancelar
                  </Button>
                </div>
              )}
            </>
          ) : (
            <>
              <p>
                Darás permiso para leer los mensajes. La aplicación no envía ni
                elimina correos.
              </p>
              <Button
                variant="default"
                className="cloud-primary"
                disabled={busy || !settings.gmailReady}
                onClick={() =>
                  run(async () => {
                    window.location.assign(await connect({ businessId }));
                  })
                }
              >
                {busy ? "Conectando…" : "Conectar Gmail"}
              </Button>
            </>
          )}
          {!settings.gmailReady && (
            <Notice kind="warning">
              Gmail aún no está habilitado. Pide al administrador que prepare
              esta conexión.
            </Notice>
          )}
          {message && <Notice>{message}</Notice>}
          {error && <Notice kind="error">{error}</Notice>}
        </div>
      </Card>
      <Card className="cloud-card">
        <div className="cloud-section-title">
          <h2>Funciones disponibles</h2>
        </div>
        <div className="cloud-service-grid">
          {[
            ["Inicio de sesión", settings.passwordAuthReady],
            ["Guardar reportes", settings.storageReady],
            ["Descarga de archivos", settings.cloudfrontReady],
            ["Conexión con Gmail", settings.gmailReady],
          ].map(([label, ready]) => (
            <div key={label}>
              <span>{label}</span>
              <strong className={ready ? "cloud-ready" : ""}>
                {ready ? "Disponible" : "Pendiente de habilitar"}
              </strong>
            </div>
          ))}
        </div>
      </Card>
      <PasswordSettings />
    </>
  );
}
