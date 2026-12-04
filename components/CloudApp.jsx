"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Card } from "@/components/ui/card";
import {
  Table as UITable,
  TableRow,
  TableCell,
  TableHead,
  TableHeader,
  TableBody,
} from "@/components/ui/table";

import { Component, useRef, useState } from "react";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "../convex/_generated/api";
import PasswordSettings from "./PasswordSettings.jsx";
import VendtyConnection from "./VendtyConnection.jsx";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
  Wallet,
  TrendingUp,
  Percent,
  ShoppingBag,
} from "lucide-react";

const integer = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const statuses = {
  pending: "Pendiente",
  uploading: "En carga",
  uploaded: "Recibido",
  queued: "En espera",
  cleaning: "Preparando reintento",
  processing: "Procesando",
  validating: "Validando",
  published: "Publicado",
  completed: "Publicado",
  duplicate: "Ya importado",
  failed: "Falló la importación",
  quarantined: "Requiere revisión",
  conflict: "Conflicto entre reportes",
  superseded: "Reemplazado",
  cleaning: "Preparando reintento",
};
const views = [
  ["summary", "Resumen"],
  ["products", "Productos"],
  ["baskets", "Canastas"],
  ["invoices", "Facturas"],
  ["imports", "Reportes"],
  ["connections", "Conexiones"],
];
const viewIcons = {
  summary: ChartColumn,
  products: Boxes,
  baskets: ShoppingBasket,
  invoices: ReceiptText,
  imports: Files,
  connections: Plug,
};

function money(value = "0") {
  const amount = BigInt(value ?? "0");
  const cents = ((amount < 0n ? -amount : amount) + 5000n) / 10000n;
  return `${amount < 0n ? "-" : ""}$ ${integer.format(cents / 100n)},${String(cents % 100n).padStart(2, "0")}`;
}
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
    : "Sin sincronización";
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
function Metric({ label, value, note, icon: Icon = Wallet }) {
  return (
    <Card className="cloud-metric">
      <div className="cloud-metric-icon">
        <span>{label}</span>
        <Icon aria-hidden="true" />
      </div>
      <strong>{value}</strong>
      <small>{note}</small>
    </Card>
  );
}
function Bars({ rows, labelKey, valueKey = "gross" }) {
  const maximum = rows.reduce((max, row) => {
    const value = BigInt(row[valueKey] ?? "0");
    const abs = value < 0n ? -value : value;
    return abs > max ? abs : max;
  }, 1n);
  return (
    <div className="cloud-bars">
      {rows.map((row, index) => {
        const value = BigInt(row[valueKey] ?? "0");
        const width =
          Number(((value < 0n ? -value : value) * 10000n) / maximum) / 100;
        return (
          <div className="cloud-bar" key={`${row[labelKey]}-${index}`}>
            <span>{row[labelKey]}</span>
            <div className="cloud-bar-track" aria-hidden="true">
              <i
                className={value < 0n ? "cloud-negative" : ""}
                style={{ width: `${width}%` }}
              />
            </div>
            <strong>{money(value)}</strong>
          </div>
        );
      })}
      {rows.length === 0 && <p>Sin registros para esta selección.</p>}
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
        <h1>Crea tu espacio de negocio</h1>
        <p>
          Los reportes, conexiones y análisis estarán asociados a este espacio
          privado.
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
            {busy ? "Creando…" : "Crear espacio"}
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

function Workspace({ business, settings }) {
  const { signOut } = useAuthActions();
  const localAccess = useQuery(api.settings.localReportAccess, {});
  const [view, setView] = useState("summary");
  const [range, setRange] = useState({ from: "", to: "" });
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
  const dashboard = useQuery(
    api.analytics.dashboard,
    hasRange && analytical ? { businessId: business._id, ...filters } : "skip",
  );
  const totals = dashboard?.totals;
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
  async function logout() {
    try {
      await signOut();
      window.location.assign("/signin");
    } catch {
      setError("No se pudo cerrar la sesión. Inténtalo de nuevo.");
    }
  }
  return (
    <div className="cloud-app">
      <a className="cloud-skip-link" href="#workspace-content">
        Ir al contenido
      </a>
      <header className="cloud-topbar">
        <a className="cloud-brand" href="/">
          <span className="cloud-brand-mark" aria-hidden="true">
            <ChartNoAxesCombined className="size-6" />
          </span>
          <span>
            Sabrositas<small>Inteligencia de negocio</small>
          </span>
        </a>
        <div className="cloud-account">
          <span>{business.name}</span>
          <Button variant="outline" onClick={logout}>
            <LogOut aria-hidden="true" />
            Cerrar sesión
          </Button>
        </div>
      </header>
      <main className="cloud-shell" id="workspace-content" tabIndex={-1}>
        <div className="cloud-title-row">
          <div>
            <span className="cloud-eyebrow">TU NEGOCIO, EN PERSPECTIVA</span>
            <h1>
              {view === "imports"
                ? "Tus reportes"
                : view === "connections"
                  ? "Conexiones y automatización"
                  : "Ventas y margen bruto"}
            </h1>
            <p>
              {view === "imports"
                ? "Archivos originales, validaciones e historial de publicación."
                : view === "connections"
                  ? "Recibe reportes y sigue el estado de cada conexión."
                  : "Explora lo que se vende, cuándo se vende y cuánto aporta."}
            </p>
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
        <Tabs value={view} onValueChange={setView}>
          <div className="cloud-navigation">
            <TabsList aria-label="Secciones del negocio">
              {views.map(([key, label]) => {
                const Icon = viewIcons[key];
                return (
                  <TabsTrigger key={key} value={key}>
                    <Icon aria-hidden="true" />
                    {label}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>
          <TabsContent value={view}>
            {error && <Notice kind="error">{error}</Notice>}
            {analytical && (
              <>
                <Card
                  className="cloud-card cloud-filters"
                  aria-label="Filtros del análisis"
                >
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
                  <Label>
                    Hora
                    <NativeSelect
                      value={selection.hour}
                      onChange={(e) =>
                        setSelection({ ...selection, hour: e.target.value })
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
                    Almacén
                    <NativeSelect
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
                    Pago
                    <NativeSelect
                      value={selection.payment}
                      onChange={(e) =>
                        setSelection({ ...selection, payment: e.target.value })
                      }
                    >
                      <option value="">Todas las etiquetas</option>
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
                    Consumo de empleados
                    <NativeSelect
                      value={selection.scope}
                      onChange={(e) =>
                        setSelection({ ...selection, scope: e.target.value })
                      }
                    >
                      <option value="all">Incluir todo</option>
                      <option value="external">Excluir consumo</option>
                      <option value="internal">Solo consumo</option>
                    </NativeSelect>
                  </Label>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setRange({ from: "", to: "" });
                      setSelection({
                        hour: "",
                        warehouse: "",
                        payment: "",
                        scope: "all",
                      });
                    }}
                  >
                    Restablecer
                  </Button>
                </Card>
                {!hasRange ? (
                  <Card className="cloud-card">
                    <Empty title="Tu primer análisis empieza con un reporte">
                      Importa el archivo Transacciones para ver las ventas y los
                      productos relacionados con cada factura.
                    </Empty>
                  </Card>
                ) : dashboard === undefined ? (
                  <Loading>Consultando el período seleccionado…</Loading>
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
                    <div className="cloud-data-status">
                      <span>
                        {integer.format(
                          dashboard.invoiceCount ?? dashboard.count ?? 0,
                        )}{" "}
                        facturas seleccionadas · {filters.from} al {filters.to}
                      </span>
                      <span>
                        Revisión {dashboard.revision ?? business.revision ?? 0}{" "}
                        · COP
                      </span>
                    </div>
                    <section
                      className="cloud-metrics"
                      aria-label="Indicadores del período"
                    >
                      <Metric
                        label="Venta con impuestos"
                        value={money(totals?.gross)}
                        note="Propinas no incluidas"
                      />
                      <Metric
                        icon={TrendingUp}
                        label="Utilidad bruta"
                        value={money(totals?.profit)}
                        note="Venta sin impuestos menos costo"
                      />
                      <Metric
                        icon={Percent}
                        label="Margen bruto"
                        value={margin(totals?.profit, totals?.net)}
                        note="Calculado sobre la venta sin impuestos"
                      />
                      <Metric
                        icon={ShoppingBag}
                        label="Ticket promedio"
                        value={money(dashboard.average)}
                        note={`Mediana ${money(dashboard.median)}`}
                      />
                    </section>
                    {(dashboard.invoiceCount ?? dashboard.count ?? 0) === 0 && (
                      <Notice>
                        No hay registros para estos filtros. Esto no confirma
                        que el negocio haya estado cerrado.
                      </Notice>
                    )}
                    {view === "summary" && <Summary data={dashboard} />}{" "}
                    {view === "products" && <Products data={dashboard} />}{" "}
                    {view === "baskets" && <Baskets data={dashboard} />}{" "}
                    {view === "invoices" && (
                      <Invoices
                        key={JSON.stringify([filters, business.revision])}
                        businessId={business._id}
                        filters={filters}
                      />
                    )}
                    <div className="cloud-method-note">
                      <strong>Cobertura y método</strong>
                      <p>
                        Fechas y horas del reporte, en la zona del negocio. Los
                        días sin filas se muestran como días sin registros. La
                        utilidad es bruta: no incluye gastos operativos ni
                        comisiones externas.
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
          </TabsContent>
        </Tabs>
        <footer className="cloud-footer">
          <span>
            {business.name} · {business.timezone || "America/Bogota"} · Acceso
            privado
          </span>
          {localAccess && <a href="/local">Ver reporte local de referencia</a>}
        </footer>
      </main>
    </div>
  );
}

function Summary({ data }) {
  const totals = data.totals;
  return (
    <>
      <div className="cloud-chart-grid">
        <Card className="cloud-card">
          <div className="cloud-section-title">
            <div>
              <h2>Ventas por día</h2>
              <p>Venta con impuestos del período</p>
            </div>
          </div>
          <Bars rows={data.daily ?? []} labelKey="day" />
        </Card>
        <Card className="cloud-card">
          <div className="cloud-section-title">
            <div>
              <h2>El ritmo del negocio</h2>
              <p>Ventas acumuladas por hora</p>
            </div>
          </div>
          <Bars
            rows={(data.hourly ?? []).map((row) => ({
              ...row,
              label: `${row.hour}:00`,
            }))}
            labelKey="label"
          />
        </Card>
      </div>
      <Card className="cloud-card">
        <div className="cloud-section-title">
          <h2>De la venta a la utilidad bruta</h2>
        </div>
        <div className="cloud-reconciliation">
          <div>
            <span>Venta sin impuestos</span>
            <strong>{money(totals.net)}</strong>
          </div>
          <div>
            <span>Impuestos</span>
            <strong>{money(totals.tax)}</strong>
          </div>
          <div>
            <span>Costo reportado</span>
            <strong>{money(totals.cost)}</strong>
          </div>
          <div>
            <span>Descuentos aplicados</span>
            <strong>{money(totals.discount)}</strong>
          </div>
          <div>
            <span>Unidades</span>
            <strong>{integer.format(totals.quantity ?? 0)}</strong>
          </div>
          <div>
            <span>Unidades devueltas</span>
            <strong>{integer.format(totals.returned ?? 0)}</strong>
          </div>
        </div>
        <p className="cloud-card-note">
          Los descuentos ya están incluidos en la venta neta; no se restan de
          nuevo. Las etiquetas de pago mixto se conservan juntas porque el
          reporte no distribuye sus importes.
        </p>
      </Card>
      <Card className="cloud-card">
        <div className="cloud-section-title">
          <h2>Ventas por etiqueta de pago</h2>
        </div>
        <GroupTable rows={data.payments ?? []} label="Etiqueta" />
      </Card>
    </>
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
        "Facturas con el grupo",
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
          <TableCell>{integer.format(row.quantity ?? 0)}</TableCell>
          <TableCell>{money(row.net)}</TableCell>
          <TableCell>{money(row.cost)}</TableCell>
          <TableCell
            className={BigInt(row.profit ?? "0") < 0n ? "cloud-loss" : ""}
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

function Products({ data }) {
  const [group, setGroup] = useState("products");
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState("net");
  const entries = (data[group] ?? [])
    .filter((row) =>
      `${row.label ?? row.name ?? ""} ${row.key ?? row.code ?? ""}`
        .toLocaleLowerCase("es")
        .includes(search.toLocaleLowerCase("es")),
    )
    .sort((a, b) => {
      const x = BigInt(a[order] ?? "0"),
        y = BigInt(b[order] ?? "0");
      return x === y ? 0 : x > y ? -1 : 1;
    });
  return (
    <Card className="cloud-card">
      <div className="cloud-section-title">
        <div>
          <h2>Qué aporta cada producto</h2>
          <p>
            Los importes se suman; las facturas de grupos diferentes pueden
            coincidir.
          </p>
        </div>
      </div>
      <div className="cloud-controls">
        <Label>
          Agrupar por
          <NativeSelect
            value={group}
            onChange={(e) => setGroup(e.target.value)}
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
            onChange={(e) => setSearch(e.target.value)}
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
      {entries.length ? (
        <GroupTable
          rows={entries}
          label={
            group === "products"
              ? "Producto / SKU"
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
  );
}

function Baskets({ data }) {
  return (
    <Card className="cloud-card">
      <div className="cloud-section-title">
        <div>
          <h2>Productos que se venden juntos</h2>
          <p>
            Cada pareja cuenta una sola vez por factura, incluso si un producto
            aparece en varias líneas.
          </p>
        </div>
      </div>
      {data.baskets?.length ? (
        <Table
          headers={[
            "Pareja de productos",
            "Facturas juntas",
            "Participación",
            "A → B",
            "B → A",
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
        Participación: facturas con ambos productos sobre todas las facturas
        seleccionadas. A → B: proporción de facturas con A que también incluyen
        B. Estos valores describen asociaciones, no causas.
      </p>
    </Card>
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
          <h2>De la factura al producto</h2>
          <p>
            Los resúmenes históricos permanecen disponibles. El detalle depende
            de su período de conservación.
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
            <Notice>No se encontró esta factura en la revisión actual.</Notice>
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
                    "Fila",
                    "Producto",
                    "Cantidad",
                    "Venta neta",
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
                      <TableCell>{integer.format(line.quantity)}</TableCell>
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
                <TableCell>{integer.format(invoice.quantity)}</TableCell>
                <TableCell>{money(invoice.gross)}</TableCell>
                <TableCell
                  className={
                    BigInt(invoice.profit ?? "0") < 0n ? "cloud-loss" : ""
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
      setMessage("Preparando la carga privada…");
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
        "Archivo recibido. La validación y el procesamiento continuarán en segundo plano.",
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
            <h2>Importar Transacciones</h2>
            <p>
              Conservamos el archivo original y validamos sus importes antes de
              publicar resultados.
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
            El almacenamiento privado todavía no está listo. La carga estará
            disponible cuando se complete su configuración.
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
              Una importación fallida conserva la última revisión publicada.
            </p>
          </div>
        </div>
        {imports === undefined ? (
          <div className="cloud-empty" role="status">
            Consultando reportes…
          </div>
        ) : imports.length === 0 ? (
          <Empty title="Todavía no hay reportes">
            El primer archivo aparecerá aquí con su estado y período observado.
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
                        {integer.format(file.lineCount ?? 0)} líneas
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
                      Revisar reemplazo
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
                      ¿Este reporte corrige las facturas en conflicto?
                    </strong>
                    <p>
                      Al confirmar, sus versiones en este archivo reemplazarán
                      las versiones anteriores. Las demás facturas se
                      conservarán y los totales se recalcularán.
                    </p>
                    <div>
                      <Button
                        variant="default"
                        className="cloud-primary"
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
                        variant="outline"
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
            <h2>Reportes por Gmail</h2>
            <p>
              Autoriza la lectura de un buzón para importar los archivos
              recibidos.
            </p>
          </div>
          <Badge
            variant="secondary"
            className={`cloud-status ${gmail?.status === "connected" ? "cloud-status-published" : ""}`}
          >
            {gmail
              ? gmail.status === "reconnect"
                ? "Renovar permiso"
                : gmail.status === "error"
                  ? "Revisar conexión"
                  : "Conectado"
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
                  <dt>Buzón</dt>
                  <dd>{gmail.email}</dd>
                </div>
                <div>
                  <dt>Última sincronización</dt>
                  <dd>{dateTime(gmail.lastSyncAt)}</dd>
                </div>
                <div>
                  <dt>Filtro de mensajes</dt>
                  <dd>{gmail.query || "Reportes Excel del buzón conectado"}</dd>
                </div>
                <div>
                  <dt>Estado</dt>
                  <dd>{gmail.status}</dd>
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
                        "Sincronización solicitada. El estado se actualizará automáticamente.",
                      );
                    })
                  }
                >
                  Sincronizar ahora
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
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirm(true)}
                >
                  Desconectar
                </Button>
              </div>
              {confirm && (
                <div className="cloud-confirm">
                  <strong>¿Desconectar este buzón?</strong>
                  <p>
                    Se detendrán las nuevas importaciones. Los reportes ya
                    importados se conservarán.
                  </p>
                  <Button
                    variant="outline"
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
                    variant="outline"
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
                Conecta preferiblemente un buzón dedicado a los reportes del
                negocio. El permiso solicitado es de lectura; la aplicación no
                envía ni elimina mensajes.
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
              La integración de Gmail está pendiente de configuración.
            </Notice>
          )}
          {message && <Notice>{message}</Notice>}
          {error && <Notice kind="error">{error}</Notice>}
        </div>
      </Card>
      <Card className="cloud-card">
        <div className="cloud-section-title">
          <h2>Disponibilidad del espacio</h2>
        </div>
        <div className="cloud-service-grid">
          {[
            ["Correo y contraseña", settings.passwordAuthReady],
            ["Almacenamiento privado", settings.storageReady],
            ["Descarga de archivos", settings.cloudfrontReady],
            ["Integración Gmail", settings.gmailReady],
          ].map(([label, ready]) => (
            <div key={label}>
              <span>{label}</span>
              <strong className={ready ? "cloud-ready" : ""}>
                {ready ? "Disponible" : "Pendiente"}
              </strong>
            </div>
          ))}
        </div>
      </Card>
      <PasswordSettings />
      <div className="cloud-method-note">
        <strong>Importar un archivo no modifica el punto de venta</strong>
        <p>
          Configura la importación desde Vendty o conecta un buzón de Gmail para
          procesar los reportes recibidos. Las ejecuciones y los resultados de
          importación se muestran por separado. No se realiza ningún cierre de
          caja.
        </p>
      </div>
    </>
  );
}
