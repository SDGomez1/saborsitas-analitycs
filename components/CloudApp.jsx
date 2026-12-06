"use client";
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

import { Component, useEffect, useRef, useState } from "react";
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
import SummaryToolbar from "./SummaryToolbar.jsx";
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
  SlidersHorizontal,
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
  summary: [
    "Tu negocio, de un vistazo",
    "Entiende qué deja la venta y dónde poner la atención.",
  ],
  products: [
    "Tus productos",
    "Explora qué se vende y cuánto aporta cada producto.",
  ],
  baskets: [
    "Compras conjuntas",
    "Descubre qué productos aparecen juntos en las facturas.",
  ],
  invoices: [
    "Tus facturas",
    "Consulta el detalle de las ventas del período seleccionado.",
  ],
  imports: [
    "Tus reportes",
    "Sube tus archivos de ventas, revisa su estado y descarga los originales.",
  ],
  connections: [
    "Conexiones y actualizaciones",
    "Conecta Vendty o Gmail para mantener tus ventas al día.",
  ],
  inventory: [
    "Inventario",
    "Consulta existencias, reposición y compras de inventario.",
  ],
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
function Table({ headers, children }) {
  return (
    <div className="cloud-tablewrap">
      <UITable>
        <TableHeader>
          <TableRow>
            {headers.map((h) => (
              <TableHead key={h} scope="col">
                {h}
              </TableHead>
            ))}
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
    return this.state.error ? (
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
    ) : (
      this.props.children
    );
  }
}

export default function CloudApp() {
  return (
    <CloudBoundary>
      <WorkspaceEntry />
    </CloudBoundary>
  );
}

function WorkspaceEntry() {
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
          <a className="cloud-link" href="/signin">
            Iniciar sesión
          </a>
        </Card>
      </main>
    );
  return business ? (
    <Workspace key={business._id} business={business} settings={settings} />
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
        <span className="cloud-eyebrow">COMENCEMOS</span>
        <h1>Agrega tu negocio</h1>
        <p>
          Aquí podrás guardar los reportes de tu negocio y consultar sus ventas
          de forma privada.
        </p>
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

function WorkspaceNavigation({ view, onSelect }) {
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
                key={key}
                variant="ghost"
                aria-current={view === key ? "page" : undefined}
                aria-controls="workspace-content"
                onClick={() => onSelect(key)}
              >
                <Icon aria-hidden="true" />
                {label}
              </Button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function Workspace({ business, settings }) {
  const { signOut } = useAuthActions();
  const localAccess = useQuery(api.settings.localReportAccess, {});
  const [view, setView] = useState("summary");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const focusAfterMenu = useRef(false);
  const [productFocus, setProductFocus] = useState("");
  const focusResults = useRef(false);
  const [range, setRange] = useState({ from: "", to: "" });
  const [summaryOptions, setSummaryOptions] = useState({
    comparison: "previous",
    interval: "day",
    breakdown: "none",
  });
  const [selection, setSelection] = useState({
    hour: "",
    warehouse: "",
    payment: "",
    scope: "all",
  });
  const [error, setError] = useState("");
  const filters = {
    ...selection,
    from: range.from || business.from || "",
    to: range.to || business.to || "",
  };
  const hasRange = Boolean(
    filters.from && filters.to && filters.from <= filters.to,
  );
  const analytical = ["summary", "products", "baskets", "invoices"].includes(
    view,
  );
  const activeFilters = [
    selection.hour && `${selection.hour}:00–${selection.hour}:59`,
    selection.warehouse && `Almacén: ${selection.warehouse}`,
    selection.payment && `Pago: ${selection.payment}`,
    selection.scope === "external" && "Sin consumo de empleados",
    selection.scope === "internal" && "Solo consumo de empleados",
  ].filter(Boolean);
  const dashboard = useQuery(
    api.analytics.dashboard,
    hasRange && analytical
      ? {
          businessId: business._id,
          ...filters,
          ...(view === "summary"
            ? {
                includeCoverage: true,
                ...(summaryOptions.breakdown === "none"
                  ? {}
                  : { breakdown: summaryOptions.breakdown }),
              }
            : {}),
        }
      : "skip",
  );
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
  const changeRange = (key, value) =>
    setRange((previous) => {
      const next = {
        from: previous.from || business.from || "",
        to: previous.to || business.to || "",
        [key]: value,
      };
      if (key === "from" && value > next.to) next.to = value;
      if (key === "to" && value < next.from) next.from = value;
      return next;
    });
  const resetFilters = () => {
    setRange({ from: "", to: "" });
    setSelection({ hour: "", warehouse: "", payment: "", scope: "all" });
    setProductFocus("");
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
    if (reset) resetFilters();
    if (day) setRange({ from: day, to: day });
    else if (from !== undefined && to !== undefined) setRange({ from, to });
    if (hour !== undefined || warehouse !== undefined || payment !== undefined)
      setSelection((previous) => ({
        ...previous,
        ...(hour !== undefined ? { hour } : {}),
        ...(warehouse !== undefined ? { warehouse } : {}),
        ...(payment !== undefined ? { payment } : {}),
      }));
    setProductFocus(product || "");
    if (nextView) setView(nextView);
    focusResults.current = true;
  };
  const recentDays = (days) => {
    if (!business.to) return;
    const start = new Date(business.to + "T00:00:00Z");
    start.setUTCDate(start.getUTCDate() - days + 1);
    setRange({
      from: [start.toISOString().slice(0, 10), business.from || ""]
        .sort()
        .at(-1),
      to: business.to,
    });
  };
  async function logout() {
    try {
      await signOut();
      window.location.assign("/signin");
    } catch {
      setError("No se pudo cerrar la sesión. Inténtalo de nuevo.");
    }
  }
  const selectView = (key) => {
    setView(key);
    setProductFocus("");
    if (mobileMenuOpen) {
      focusAfterMenu.current = true;
      setMobileMenuOpen(false);
    }
  };
  return (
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
              <WorkspaceNavigation view={view} onSelect={selectView} />
            </SheetContent>
          </Sheet>
          <a className="cloud-brand" href="/">
            <span className="cloud-brand-mark" aria-hidden="true">
              <ChartNoAxesCombined className="size-6" />
            </span>
            <span>
              Sabrositas<small>Análisis de ventas</small>
            </span>
          </a>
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
          <WorkspaceNavigation view={view} onSelect={selectView} />
          <p className="cloud-sidebar-note">
            Tus ventas, reportes y conexiones en un solo lugar.
          </p>
        </aside>
        <main
          className="cloud-shell cloud-workspace-main"
          id="workspace-content"
          tabIndex={-1}
        >
          <div className="cloud-title-row">
            <div>
              <span className="cloud-eyebrow">ANÁLISIS DE VENTAS</span>
              <h1>{viewHeadings[view][0]}</h1>
              <p>{viewHeadings[view][1]}</p>
            </div>
            <Button
              variant="default"
              className="cloud-primary"
              onClick={() => setView("imports")}
            >
              <Upload aria-hidden="true" />
              Importar reporte
            </Button>
          </div>
          <div className="cloud-workspace-content">
            {error && <Notice kind="error">{error}</Notice>}
            {analytical && (
              <>
                {view === "summary" ? (
                  <SummaryToolbar
                    filters={filters}
                    selection={selection}
                    options={summaryOptions}
                    business={business}
                    dashboard={dashboard}
                    onRangeChange={changeRange}
                    onRecentDays={recentDays}
                    onSelectionChange={(key, value) =>
                      setSelection((previous) => ({
                        ...previous,
                        [key]: value,
                      }))
                    }
                    onOptionsChange={(key, value) =>
                      setSummaryOptions((previous) => ({
                        ...previous,
                        [key]: value,
                      }))
                    }
                    onReset={resetFilters}
                  />
                ) : (
                  <Card
                    className="cloud-card cloud-filters"
                    aria-label="Filtros del análisis"
                  >
                    <div className="cloud-period-controls">
                      <Label>
                        Desde
                        <Input
                          type="date"
                          value={filters.from}
                          onChange={(e) => changeRange("from", e.target.value)}
                          max={business.to || undefined}
                        />
                      </Label>
                      <Label>
                        Hasta
                        <Input
                          type="date"
                          value={filters.to}
                          onChange={(e) => changeRange("to", e.target.value)}
                          max={business.to || undefined}
                        />
                      </Label>
                      <div
                        className="cloud-period-shortcuts"
                        role="group"
                        aria-label="Períodos rápidos"
                      >
                        <Button
                          variant="outline"
                          disabled={!business.to}
                          onClick={() => recentDays(7)}
                        >
                          Últimos 7 días
                        </Button>
                        <Button
                          variant="outline"
                          disabled={!business.to}
                          onClick={() => recentDays(30)}
                        >
                          Últimos 30 días
                        </Button>
                        <span>
                          Hasta el último registro del reporte, no hasta hoy.
                        </span>
                      </div>
                    </div>
                    <details className="cloud-more-filters">
                      <summary>
                        <SlidersHorizontal aria-hidden="true" />
                        Más filtros
                        {activeFilters.length > 0 && (
                          <Badge variant="secondary">
                            {activeFilters.length} activos
                          </Badge>
                        )}
                      </summary>
                      <div className="cloud-filter-fields">
                        <Label>
                          <span id="analysis-hour-label">Hora</span>
                          <NativeSelect
                            aria-labelledby="analysis-hour-label"
                            value={selection.hour}
                            onChange={(e) =>
                              setSelection({
                                ...selection,
                                hour: e.target.value,
                              })
                            }
                          >
                            <option value="">Todas las horas</option>
                            {Array.from({ length: 24 }, (_, i) =>
                              String(i).padStart(2, "0"),
                            ).map((hour) => (
                              <option key={hour} value={hour}>
                                {hour}:00–{hour}:59
                              </option>
                            ))}
                          </NativeSelect>
                        </Label>
                        <Label>
                          <span id="analysis-warehouse-label">Almacén</span>
                          <NativeSelect
                            aria-labelledby="analysis-warehouse-label"
                            value={selection.warehouse}
                            onChange={(e) =>
                              setSelection({
                                ...selection,
                                warehouse: e.target.value,
                              })
                            }
                          >
                            <option value="">Todos</option>
                            {[
                              ...new Set(
                                [
                                  ...(dashboard?.warehouses ?? []),
                                  selection.warehouse,
                                ].filter(Boolean),
                              ),
                            ].map((name) => (
                              <option key={name}>{name}</option>
                            ))}
                          </NativeSelect>
                        </Label>
                        <Label>
                          <span id="analysis-payment-label">Pago</span>
                          <NativeSelect
                            aria-labelledby="analysis-payment-label"
                            value={selection.payment}
                            onChange={(e) =>
                              setSelection({
                                ...selection,
                                payment: e.target.value,
                              })
                            }
                          >
                            <option value="">Todos los tipos de pago</option>
                            {[
                              ...new Set(
                                [
                                  ...(dashboard?.paymentsOptions ?? []),
                                  selection.payment,
                                ].filter(Boolean),
                              ),
                            ].map((name) => (
                              <option key={name}>{name}</option>
                            ))}
                          </NativeSelect>
                        </Label>
                        <Label>
                          <span id="analysis-scope-label">
                            Consumo de empleados
                          </span>
                          <NativeSelect
                            aria-labelledby="analysis-scope-label"
                            value={selection.scope}
                            onChange={(e) =>
                              setSelection({
                                ...selection,
                                scope: e.target.value,
                              })
                            }
                          >
                            <option value="all">Incluir todo</option>
                            <option value="external">Excluir consumo</option>
                            <option value="internal">Solo consumo</option>
                          </NativeSelect>
                        </Label>
                      </div>
                    </details>
                    <div className="cloud-filter-summary">
                      <div aria-label="Filtros aplicados">
                        {activeFilters.length ? (
                          activeFilters.map((label) => (
                            <Badge variant="outline" key={label}>
                              {label}
                            </Badge>
                          ))
                        ) : (
                          <span>
                            Todos los almacenes y pagos · Incluye consumo de
                            empleados
                          </span>
                        )}
                      </div>
                      <Button variant="ghost" size="sm" onClick={resetFilters}>
                        Quitar filtros
                      </Button>
                    </div>
                  </Card>
                )}
                <p
                  className="sr-only"
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {hasRange && dashboard === undefined
                    ? "Estamos preparando el análisis del período seleccionado."
                    : dashboard?.error
                      ? "No se pudo consultar este período. Acorta las fechas e inténtalo de nuevo."
                      : dashboard
                        ? `${dashboard.invoiceCount ?? dashboard.count} facturas registradas. Resultados actualizados.`
                        : "Selecciona un período para ver los resultados."}
                </p>
                {!hasRange ? (
                  <Card className="cloud-card">
                    <Empty title="Tu primer análisis empieza con un reporte">
                      Ve a Reportes y sube el Excel de Transacciones de Vendty,
                      o conecta tu cuenta en Conexiones para traerlo
                      automáticamente.
                    </Empty>
                  </Card>
                ) : dashboard === undefined ? (
                  <RestaurantLoading />
                ) : dashboard.error ? (
                  <Card className="cloud-card cloud-query-error">
                    <Notice kind="warning">{dashboard.error}</Notice>
                    <p>
                      Acorta el rango de fechas para consultar el análisis. Tus
                      reportes y conexiones siguen disponibles.
                    </p>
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
                      <span>
                        Pesos colombianos · Datos de los reportes disponibles
                      </span>
                    </div>
                    {view !== "summary" && (
                      <RestaurantMetrics data={dashboard} view={view} />
                    )}
                    {view === "summary" && (
                      <RestaurantOverview
                        businessId={business._id}
                        summaryOptions={summaryOptions}
                        data={dashboard}
                        filters={filters}
                        onExplore={explore}
                      />
                    )}
                    {view === "products" && (
                      <Products
                        key={productFocus}
                        data={dashboard}
                        initialProduct={productFocus}
                      />
                    )}
                    {view === "baskets" && <Baskets data={dashboard} />}
                    {view === "invoices" && (
                      <Invoices
                        key={JSON.stringify([filters, business.revision])}
                        businessId={business._id}
                        filters={filters}
                      />
                    )}
                    <div className="cloud-method-note">
                      <strong>Cómo leer estos resultados</strong>
                      <p>
                        Se usan las fechas y horas del reporte. Un día sin
                        registros no confirma que no hubo ventas. La utilidad
                        bruta todavía no descuenta gastos como arriendo, nómina
                        o comisiones.
                      </p>
                      {typeof dashboard.coverage === "string" && (
                        <p>{dashboard.coverage}</p>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
            {view === "imports" && (
              <Imports businessId={business._id} settings={settings} />
            )}
            {view === "connections" && (
              <Connections businessId={business._id} settings={settings} />
            )}
            {view === "inventory" && (
              <InventoryPurchases businessId={business._id} />
            )}
          </div>
          <footer className="cloud-footer">
            <span>
              {business.name} · {business.timezone || "America/Bogota"} · Acceso
              privado
            </span>
            {localAccess && (
              <a href="/local">Ver reporte local de referencia</a>
            )}
          </footer>
        </main>
      </div>
    </div>
  );
}

function GroupTable({ rows, label = "Grupo" }) {
  return (
    <Table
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

function Products({ data, initialProduct = "" }) {
  const [group, setGroup] = useState("products");
  const [search, setSearch] = useState("");
  const [selectedProduct, setSelectedProduct] = useState(initialProduct);
  const detailTitle = useRef(null);
  useEffect(() => {
    if (selectedProduct) detailTitle.current?.focus();
  }, [selectedProduct]);
  const [order, setOrder] = useState("net");
  const entries = (data[group] ?? [])
    .filter((row) =>
      selectedProduct && group === "products"
        ? (row.code ?? row.key) === selectedProduct
        : `${row.label ?? row.name ?? ""} ${row.key ?? row.code ?? ""}`
            .toLocaleLowerCase("es")
            .includes(search.toLocaleLowerCase("es")),
    )
    .sort((a, b) => {
      const x = BigInt(a[order] ?? "0"),
        y = BigInt(b[order] ?? "0");
      return x === y ? 0 : x > y ? -1 : 1;
    });
  return (
    <>
      <ProductInsights
        data={data}
        onProduct={(product) => {
          setSelectedProduct(product.code);
          setSearch("");
          setGroup("products");
        }}
      />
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
                setSelectedProduct("");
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
                setSelectedProduct("");
              }}
              placeholder="Nombre o código"
            />
          </Label>
          <Label>
            Ordenar por
            <NativeSelect
              value={order}
              onChange={(e) => setOrder(e.target.value)}
            >
              <option value="net">Venta sin impuestos</option>
              <option value="profit">Utilidad bruta</option>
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
            <p>
              Cada pareja cuenta una sola vez por factura, incluso si un
              producto aparece en varias líneas.
            </p>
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
          A es el primer producto de la pareja y B el segundo. Por ejemplo, un
          40 % en «compras de A con B» significa que 4 de cada 10 facturas con A
          también tienen B. Que se compren juntos no significa que uno provoque
          la compra del otro.
        </p>
      </Card>
    </>
  );
}

function Invoices({ businessId, filters }) {
  const [cursors, setCursors] = useState([undefined]);
  const [selected, setSelected] = useState("");
  const cursor = cursors.at(-1);
  const result = useQuery(api.analytics.invoices, {
    businessId,
    ...filters,
    ...(cursor ? { cursor } : {}),
  });
  const detail = useQuery(
    api.analytics.invoice,
    selected ? { businessId, invoiceId: selected } : "skip",
  );
  return (
    <Card className="cloud-card">
      <div className="cloud-section-title">
        <div>
          <h2>Consulta el detalle de tus facturas</h2>
          <p>
            Pulsa el número de una factura para ver sus productos. Si el detalle
            está archivado, puedes consultar el Excel original en Reportes.
          </p>
        </div>
      </div>
      {selected && (
        <section className="cloud-invoice-detail">
          <div className="cloud-section-title">
            <h3>{detail?.summary?.number ?? "Detalle de factura"}</h3>
            <Button variant="outline" onClick={() => setSelected("")}>
              Cerrar detalle
            </Button>
          </div>
          {detail === undefined ? (
            <p role="status">Cargando detalle…</p>
          ) : !detail ? (
            <Notice>No se encontró esta factura en los datos actuales.</Notice>
          ) : (
            <>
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
                  incluido en las métricas y el archivo original está disponible
                  en Reportes.
                </Notice>
              )}
            </>
          )}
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
            <p>
              Sube el Excel del reporte «Exportar facturas (Transacciones)» de
              Vendty. Guardamos el original y comprobamos sus valores antes de
              incluirlos en el análisis.
            </p>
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
          <h3>Trae tus reportes a un solo lugar</h3>
          <p>Arrastra un archivo o selecciónalo desde tu equipo.</p>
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
            <p>
              Si un archivo no se puede cargar, los datos que ya ves en el
              análisis se conservan.
            </p>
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
            <span className="cloud-eyebrow">FUENTES CONECTADAS</span>
            <h2>Pedidos y reportes por Gmail</h2>
            <p>
              Conecta tu correo para importar las confirmaciones de pedidos de
              Sabrositas como inventario recibido y los reportes de ventas en
              Excel.
            </p>
            <p>
              Sincronización automática cada lunes a las 8:00 a. m., hora de
              Bogotá. También puedes buscar correos en cualquier momento.
            </p>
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
                    Confirmaciones de pedido de Sabrositas enviadas por
                    noreply@mailer.ww-api.com y reportes Excel adjuntos (.xlsx).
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
                        "Búsqueda solicitada. Los pedidos aparecerán en Compras de inventario y los archivos Excel en Reportes.",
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
                Te recomendamos usar un correo dedicado a los reportes del
                negocio. Darás permiso para leer sus mensajes; la aplicación no
                envía ni elimina correos.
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
      <div className="cloud-method-note">
        <strong>Importar un archivo no modifica el punto de venta</strong>
        <p>
          En Conexiones puedes ver cómo va la descarga de tus reportes. En
          Reportes puedes comprobar si sus datos ya están listos para el
          análisis. Estas conexiones no cambian tus ventas ni hacen cierres de
          caja en Vendty.
        </p>
      </div>
    </>
  );
}
