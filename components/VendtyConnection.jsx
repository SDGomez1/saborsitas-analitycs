"use client";

import { useEffect, useState } from "react";
import { useAction, useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { ConvexError } from "convex/values";
import {
  CircleCheck,
  CircleMinus,
  CircleX,
  Clock3,
  LoaderCircle,
  TriangleAlert,
} from "lucide-react";
import { api } from "../convex/_generated/api";
import {
  addDays,
  businessDay,
  manualReportEnd,
  reportRange,
  validateRange,
} from "../lib/vendty-schedule.mjs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const runLabels = {
  queued: "En espera de iniciar",
  running: "Obteniendo reporte",
  claimed: "Conectando con Vendty",
  requesting: "Solicitando reporte",
  waiting: "Vendty está preparando el Excel",
  uploading: "Guardando archivo Excel",
  importing: "Archivo recibido; preparando datos",
  completed: "Descarga completada",
  failed: "Requiere atención",
  uncertain: "Revisa si el reporte se solicitó en Vendty",
  cancelled: "Cancelada",
};

const importLabels = {
  uploading: "Guardando archivo Excel",
  queued: "Datos en espera de preparación",
  processing: "Preparando datos",
  cleaning: "Finalizando la preparación de los datos",
  published: "Datos disponibles en el análisis",
  failed: "No se pudieron cargar los datos",
  quarantined: "Reporte pendiente de revisión",
  conflict: "Correcciones por revisar",
  superseded: "Datos incluidos en una actualización posterior",
};

const weekdays = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];
const cloudLabels = {
  launching: "Preparando servicio de descarga",
  started: "Servicio de descarga iniciado",
  claimed: "Servicio de descarga conectado",
  completed: "Servicio de descarga finalizado",
  failed: "No se pudo iniciar la descarga automática",
  stopped: "Servicio de descarga detenido",
  stopping: "Deteniendo servicio de descarga",
};

const statusStyles = {
  success: {
    Icon: CircleCheck,
    className: "border-border bg-muted text-foreground",
  },
  progress: {
    Icon: LoaderCircle,
    className: "border-border bg-muted text-foreground",
  },
  queued: {
    Icon: Clock3,
    className: "border-border bg-muted text-muted-foreground",
  },
  warning: {
    Icon: TriangleAlert,
    className: "border-border bg-muted text-foreground",
  },
  error: {
    Icon: CircleX,
    className: "border-destructive/25 bg-destructive/5 text-destructive",
  },
  neutral: {
    Icon: CircleMinus,
    className: "border-border bg-muted text-muted-foreground",
  },
};

const runIndicators = {
  queued: ["En cola", "queued"],
  running: ["Descargando reporte", "progress"],
  completed: ["Descarga completada", "neutral"],
  failed: ["Error de descarga", "error"],
  uncertain: ["Solicitud por confirmar", "warning"],
  cancelled: ["Cancelada", "neutral"],
};

const importIndicators = {
  uploading: ["Guardando reporte", "progress"],
  queued: ["Datos en cola", "queued"],
  processing: ["Preparando datos", "progress"],
  cleaning: ["Finalizando", "progress"],
  published: ["Listo para analizar", "success"],
  failed: ["Error al preparar datos", "error"],
  quarantined: ["Requiere revisión", "warning"],
  conflict: ["Correcciones por revisar", "warning"],
  superseded: ["Actualizado posteriormente", "neutral"],
};

function RunStatus({ item }) {
  const useImportStatus =
    item.importStatus &&
    (["published", "superseded"].includes(item.importStatus) ||
      !["failed", "uncertain", "cancelled"].includes(item.status));
  const [label, tone] = (useImportStatus
    ? importIndicators[item.importStatus]
    : runIndicators[item.status]) || ["Estado por confirmar", "neutral"];
  const { Icon, className } = statusStyles[tone];
  const description = useImportStatus
    ? importLabels[item.importStatus] || item.importStatus
    : runLabels[item.status] || item.status;
  return (
    <div className="grid justify-items-start gap-1.5 whitespace-normal">
      <Badge variant="outline" className={`gap-1.5 px-2.5 py-1 ${className}`}>
        <Icon
          aria-hidden="true"
          className={
            tone === "progress"
              ? "animate-spin motion-reduce:animate-none"
              : undefined
          }
        />
        {label}
      </Badge>
      {description !== label && (
        <p className="text-sm text-muted-foreground">{description}</p>
      )}
      {item.completedAt && (
        <p className="text-xs text-muted-foreground">
          Finalizó: {dateTime(item.completedAt)}
        </p>
      )}
      {item.cloudStatus && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
            Detalles de descarga
          </summary>
          <div className="mt-1 grid gap-1">
            <p>{runLabels[item.status] || item.status}</p>
            <p>{cloudLabels[item.cloudStatus] || item.cloudStatus}</p>
          </div>
        </details>
      )}
    </div>
  );
}

function previousMonth() {
  const [year, month] = businessDay().split("-").map(Number);
  return {
    from: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10),
    to: new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10),
  };
}

function dateTime(value) {
  return value
    ? new Intl.DateTimeFormat("es-CO", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/Bogota",
      }).format(value)
    : "Sin registro";
}

function Credentials({ email: initialEmail, busy, submit }) {
  const [email, setEmail] = useState(initialEmail || "");
  const [password, setPassword] = useState("");
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await submit({ email: email.trim(), password })) setPassword("");
      }}
    >
      <Label className="grid gap-2" htmlFor="vendty-email">
        Correo de Vendty
        <Input
          id="vendty-email"
          type="email"
          autoComplete="section-vendty username"
          required
          maxLength={254}
          disabled={busy}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Label>
      <Label className="grid gap-2" htmlFor="vendty-password">
        Contraseña de Vendty
        <Input
          id="vendty-password"
          type="password"
          autoComplete="section-vendty current-password"
          required
          maxLength={256}
          disabled={busy}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Label>
      <p className="text-muted-foreground sm:col-span-2">
        Usa tus credenciales de Vendty. Al guardar, las actualizaciones quedan
        pausadas hasta que las actives.
      </p>
      <Button className="justify-self-start" disabled={busy}>
        {busy
          ? "Guardando…"
          : initialEmail
            ? "Actualizar conexión"
            : "Conectar Vendty"}
      </Button>
    </form>
  );
}

function Schedule({ connection, busy, submit }) {
  const [enabled, setEnabled] = useState(connection.enabled);
  const [scheduleKind, setScheduleKind] = useState(
    connection.scheduleKind || "daily",
  );
  const [hourLocal, setHourLocal] = useState(connection.hourLocal ?? 6);
  const [minuteLocal, setMinuteLocal] = useState(connection.minuteLocal ?? 0);
  const [weekday, setWeekday] = useState(connection.weekday ?? 1);
  const [intervalHours, setIntervalHours] = useState(
    connection.intervalHours ?? 6,
  );
  const [lookbackDays, setLookbackDays] = useState(
    connection.lookbackDays ?? 3,
  );
  const [coverageStart, setCoverageStart] = useState(
    connection.coverageStart || connection.coverage?.start || "",
  );
  const yesterday = reportRange(1).to;
  let range;
  try {
    range = reportRange(Number(lookbackDays));
  } catch {
    range = null;
  }
  if (range && coverageStart && coverageStart > range.from)
    range.from = coverageStart;
  const recommendedDays = scheduleKind === "weekly" ? 14 : 3;
  function preset(kind) {
    setScheduleKind(kind);
    setHourLocal(6);
    setMinuteLocal(0);
    setWeekday(1);
    setLookbackDays(kind === "weekly" ? 14 : 3);
  }
  return (
    <form
      className="grid gap-4 sm:grid-cols-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit({
          enabled,
          scheduleKind,
          hourLocal,
          minuteLocal,
          weekday,
          intervalHours,
          lookbackDays,
          ...(coverageStart ? { coverageStart } : {}),
        });
      }}
    >
      <div className="grid gap-3 rounded-lg border p-4 sm:col-span-3">
        <p className="font-medium">Opciones rápidas</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => preset("daily")}
          >
            Cada día · 6:00 a. m. · revisar 3 días
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => preset("weekly")}
          >
            Cada lunes · 6:00 a. m. · revisar 14 días
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Elige una opción, selecciona «Activas» y guarda la programación.
        </p>
      </div>
      <Label className="grid gap-2" htmlFor="vendty-enabled">
        Actualizaciones automáticas
        <NativeSelect
          id="vendty-enabled"
          aria-describedby="vendty-enabled-help"
          value={enabled ? "enabled" : "paused"}
          disabled={busy}
          onChange={(event) => setEnabled(event.target.value === "enabled")}
        >
          <option value="paused">Pausadas</option>
          <option value="enabled">Activas</option>
        </NativeSelect>
        <span
          id="vendty-enabled-help"
          className="text-sm font-normal text-muted-foreground"
        >
          Pausarlas permite seguir consultando y actualizando manualmente.
        </span>
      </Label>
      <Label className="grid gap-2" htmlFor="vendty-frequency">
        Frecuencia
        <NativeSelect
          id="vendty-frequency"
          value={scheduleKind}
          disabled={busy}
          onChange={(event) => {
            setScheduleKind(event.target.value);
            if (event.target.value === "weekly" && Number(lookbackDays) < 7)
              setLookbackDays(14);
          }}
        >
          <option value="daily">Todos los días</option>
          <option value="weekly">Una vez por semana</option>
          <option value="interval">Varias veces al día</option>
        </NativeSelect>
      </Label>
      <Label className="grid gap-2" htmlFor="vendty-time">
        {scheduleKind === "interval"
          ? "Una de las horas de actualización"
          : "Hora en Colombia"}
        <Input
          id="vendty-time"
          aria-describedby="vendty-time-help"
          type="time"
          required
          disabled={busy}
          value={`${String(hourLocal).padStart(2, "0")}:${String(minuteLocal).padStart(2, "0")}`}
          onChange={(event) => {
            if (event.target.value) {
              const [hour, minute] = event.target.value.split(":").map(Number);
              setHourLocal(hour);
              setMinuteLocal(minute);
            }
          }}
        />
        <span
          id="vendty-time-help"
          className="text-sm font-normal text-muted-foreground"
        >
          {scheduleKind === "interval"
            ? "Hora de Colombia. Por ejemplo: a las 6:00, cada 6 horas, se consulta a las 00:00, 06:00, 12:00 y 18:00."
            : "El reporte puede tardar unos minutos en estar listo."}
        </span>
      </Label>
      {scheduleKind === "weekly" && (
        <Label className="grid gap-2" htmlFor="vendty-weekday">
          Día de la semana
          <NativeSelect
            id="vendty-weekday"
            disabled={busy}
            value={weekday}
            onChange={(event) => setWeekday(Number(event.target.value))}
          >
            {weekdays.map((day, index) => (
              <option key={day} value={index}>
                {day}
              </option>
            ))}
          </NativeSelect>
        </Label>
      )}
      {scheduleKind === "interval" && (
        <Label className="grid gap-2" htmlFor="vendty-interval">
          Repetir cada
          <NativeSelect
            id="vendty-interval"
            disabled={busy}
            value={intervalHours}
            onChange={(event) => setIntervalHours(Number(event.target.value))}
          >
            {[1, 3, 6, 12].map((hours) => (
              <option key={hours} value={hours}>
                {hours} {hours === 1 ? "hora" : "horas"}
              </option>
            ))}
          </NativeSelect>
        </Label>
      )}
      <Label className="grid gap-2" htmlFor="vendty-days">
        Días anteriores a revisar
        <Input
          id="vendty-days"
          aria-describedby="vendty-days-help"
          type="number"
          min={scheduleKind === "weekly" ? 7 : 1}
          max={31}
          step={1}
          required
          disabled={busy}
          value={lookbackDays}
          onChange={(event) =>
            setLookbackDays(
              event.target.value === "" ? "" : Number(event.target.value),
            )
          }
        />
        <span
          id="vendty-days-help"
          className="text-sm font-normal text-muted-foreground"
        >
          Se cuentan desde ayer hacia atrás.
          {scheduleKind === "weekly"
            ? " Elige entre 7 y 31 días."
            : " Elige entre 1 y 31 días."}
        </span>
      </Label>
      <Label className="grid gap-2" htmlFor="vendty-coverage-start">
        Fecha inicial del historial a comprobar
        <Input
          id="vendty-coverage-start"
          aria-describedby="vendty-coverage-start-help"
          type="date"
          max={yesterday}
          disabled={busy}
          value={coverageStart}
          onChange={(event) => setCoverageStart(event.target.value)}
        />
        <span
          id="vendty-coverage-start-help"
          className="text-sm font-normal text-muted-foreground"
        >
          Se buscarán los reportes faltantes desde esta fecha.
        </span>
      </Label>
      <div className="grid gap-2 text-sm text-muted-foreground sm:col-span-3">
        {range && range.from <= range.to && (
          <p>
            Revisión habitual al día de hoy:{" "}
            <strong className="text-foreground">
              {range.from} a {range.to}
            </strong>
            .
          </p>
        )}
        <p>
          Recomendado: {recommendedDays} días. Incluye todos los almacenes y
          categorías; excluye hoy.
        </p>
        <p>
          Los reportes faltantes se buscan primero. Revisa las facturas con
          cambios en Reportes para aprobar sus correcciones.
        </p>
        <p>
          Para buscar correcciones más antiguas, usa «Actualizar un período
          ahora».
        </p>
        {coverageStart &&
          connection.coverage?.start &&
          coverageStart > connection.coverage.start && (
            <p className="text-destructive">
              Al cambiar la fecha inicial por una más reciente, dejarás de
              comprobar los días anteriores a {coverageStart}.
            </p>
          )}
      </div>
      <Button className="justify-self-start" disabled={busy}>
        Guardar programación
      </Button>
    </form>
  );
}

function ManualRun({ busy, submitting, activeRun, message, error, submit }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [validation, setValidation] = useState("");
  const [latestDate, setLatestDate] = useState(() => manualReportEnd());
  useEffect(() => {
    const nextUnlock = Date.parse(`${addDays(latestDate, 1)}T22:00:00-05:00`);
    const timer = setTimeout(
      () => setLatestDate(manualReportEnd()),
      Math.max(0, nextUnlock - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [latestDate]);
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setValidation("");
        if (Boolean(from) !== Boolean(to)) {
          setValidation("Elige una fecha inicial y una final.");
          return;
        }
        try {
          if (from) validateRange(from, to, Date.now(), { manual: true });
        } catch (cause) {
          setValidation(cause.message);
          return;
        }
        submit(from ? { from, to } : {});
      }}
    >
      <Label className="grid gap-2" htmlFor="vendty-from">
        Desde (opcional)
        <Input
          id="vendty-from"
          type="date"
          value={from}
          max={to && to < latestDate ? to : latestDate}
          disabled={busy}
          onChange={(event) => setFrom(event.target.value)}
        />
      </Label>
      <Label className="grid gap-2" htmlFor="vendty-to">
        Hasta (opcional)
        <Input
          id="vendty-to"
          type="date"
          value={to}
          min={from || undefined}
          max={latestDate}
          disabled={busy}
          onChange={(event) => setTo(event.target.value)}
        />
      </Label>
      <p className="text-muted-foreground sm:col-span-2">
        Hasta 31 días. Puedes incluir hoy desde las 10:00 p. m., hora de
        Colombia. Sin fechas: usa los días de revisión guardados.
      </p>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => {
            const range = previousMonth();
            setFrom(range.from);
            setTo(range.to);
            setValidation("");
          }}
        >
          Seleccionar mes anterior
        </Button>
        <span className="text-sm text-muted-foreground">
          Revisión recomendada después de los ajustes mensuales.
        </span>
      </div>
      {validation && (
        <p role="alert" className="text-destructive sm:col-span-2">
          {validation}
        </p>
      )}
      <Button className="justify-self-start" disabled={busy}>
        {submitting
          ? "Encolando reporte…"
          : activeRun?.status === "queued"
            ? "Reporte en cola"
            : activeRun
              ? "Actualización en curso…"
              : "Actualizar ahora"}
      </Button>
      {(submitting || activeRun || message) && (
        <Alert className="cloud-notice sm:col-span-2" role="status">
          <AlertDescription>
            {submitting
              ? "Solicitando la actualización…"
              : activeRun
                ? `Reporte del ${activeRun.from} al ${activeRun.to}: ${
                    activeRun.status === "queued"
                      ? "en cola, esperando iniciar."
                      : activeRun.status === "completed"
                        ? "descargado; preparando los datos."
                        : "actualización en curso."
                  } Puedes seguir su avance en «Últimas actualizaciones».`
                : message}
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive" className="cloud-error sm:col-span-2">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

function Coverage({ coverage, busy, retry }) {
  if (!coverage) return null;
  const gaps = coverage.gaps || [];
  const blocked = coverage.blocked || [];
  const covered = coverage.ranges || [];
  return (
    <section
      className="grid gap-4 border-t pt-5"
      aria-labelledby="vendty-coverage-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="vendty-coverage-title" className="font-semibold">
          Fechas con datos listos
        </h3>
        <Badge variant="secondary">
          {gaps.length
            ? "Hay períodos pendientes"
            : covered.length
              ? "Datos completos para este período"
              : "Aún no hay fechas confirmadas"}
        </Badge>
      </div>
      <dl className="cloud-details">
        <div>
          <dt>Período que se comprueba</dt>
          <dd>
            {coverage.start} a {coverage.checkedThrough}
          </dd>
        </div>
        <div>
          <dt>Datos completos desde la fecha inicial hasta</dt>
          <dd>{coverage.through || "Todavía no confirmado"}</dd>
        </div>
      </dl>
      <p className="text-sm text-muted-foreground">
        Fechas con reportes validados desde el inicio del historial, incluso sin
        ventas.
      </p>
      {gaps.length > 0 && (
        <div className="grid gap-2 rounded-lg border p-4">
          <p className="font-medium">Fechas que aún faltan por confirmar</p>
          <ul className="grid max-h-48 gap-1 overflow-y-auto text-sm">
            {gaps.map((gap) => (
              <li key={`${gap.from}-${gap.to}`}>
                {gap.from} a {gap.to}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            La actualización automática busca los reportes faltantes. Resuelve
            los pendientes para que pueda continuar.
          </p>
        </div>
      )}
      {blocked.length > 0 && (
        <div className="grid gap-3 rounded-lg border border-destructive/30 p-4">
          <p className="font-medium">Requieren atención</p>
          {blocked.map((item) => (
            <div
              key={item.runId}
              className="flex flex-wrap items-center justify-between gap-3"
            >
              <div className="text-sm">
                <p>
                  {item.from} a {item.to}
                </p>
                <p className="text-muted-foreground">
                  {item.importStatus
                    ? importLabels[item.importStatus] || item.importStatus
                    : runLabels[item.status] || item.status}
                </p>
                {item.importStatus && (
                  <p className="text-muted-foreground">
                    Ve a Reportes para ver el problema y revisar el archivo.
                  </p>
                )}
              </div>
              {item.canRetry && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => retry(item.runId)}
                >
                  Volver a intentar
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {covered.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Ver períodos confirmados
          </summary>
          <ul className="mt-3 grid max-h-48 gap-1 overflow-y-auto text-sm text-muted-foreground">
            {covered.map((range) => (
              <li key={`${range.from}-${range.to}`}>
                {range.from} a {range.to}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export default function VendtyConnection({ businessId }) {
  const connection = useQuery(api.vendty.status, { businessId });
  const connect = useAction(api.vendtyActions.connect);
  const configure = useMutation(api.vendty.configure);
  const runNow = useMutation(api.vendty.runNow);
  const retry = useMutation(api.vendty.retry);
  const disconnect = useMutation(api.vendty.disconnect);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [feedbackTarget, setFeedbackTarget] = useState("connection");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const activeRun = connection?.runs?.find(
    (item) =>
      ["queued", "running"].includes(item.status) ||
      (item.status === "completed" &&
        ["uploading", "queued", "processing", "cleaning"].includes(
          item.importStatus,
        )),
  );

  async function run(operation, success, target = "connection") {
    setBusy(true);
    setFeedbackTarget(target);
    setMessage("");
    setError("");
    try {
      await operation();
      setMessage(success);
      return true;
    } catch (cause) {
      setError(
        cause instanceof ConvexError && typeof cause.data === "string"
          ? cause.data
          : "No se pudo completar la operación. Revisa la conexión e inténtalo de nuevo.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  const connectForm = (
    <Credentials
      key={connection?.email || "new"}
      email={connection?.email}
      busy={busy}
      submit={(credentials) =>
        run(
          () => connect({ businessId, ...credentials }),
          "Cuenta guardada. Las actualizaciones automáticas están pausadas: actívalas y guarda la programación. El acceso al reporte se comprobará en la primera descarga.",
        )
      }
    />
  );

  return (
    <Card className="cloud-card">
      <div className="cloud-section-title">
        <div>
          <h2>Vendty</h2>
        </div>
        <Badge
          variant="secondary"
          className={`cloud-status ${connection?.enabled ? "cloud-status-published" : ""}`}
        >
          {connection === undefined
            ? "Consultando…"
            : !connection
              ? "Sin conexión"
              : connection.enabled
                ? "Programada"
                : "Pausada"}
        </Badge>
      </div>
      <div className="cloud-connection-body grid gap-6">
        {connection === undefined ? (
          <p role="status">Consultando conexión…</p>
        ) : connection ? (
          <>
            <dl className="cloud-details">
              <div>
                <dt>Cuenta de Vendty</dt>
                <dd>{connection.email}</dd>
              </div>
              <div>
                <dt>Próxima importación programada</dt>
                <dd>
                  {connection.enabled
                    ? dateTime(connection.nextRunAt)
                    : "Programación pausada"}
                </dd>
              </div>
              <div>
                <dt>Última conexión del servicio de descarga</dt>
                <dd>{dateTime(connection.lastWorkerAt)}</dd>
              </div>
              <div>
                <dt>Zona horaria</dt>
                <dd>Hora de Colombia</dd>
              </div>
              <div>
                <dt>Dónde se descargan los reportes</dt>
                <dd>
                  {connection.workerMode === "fargate"
                    ? connection.cloudReady
                      ? "En línea, automáticamente"
                      : "En línea, pendiente de configuración"
                    : "Computador o servidor local"}
                </dd>
              </div>
            </dl>
            <section
              className="grid gap-4"
              aria-labelledby="vendty-schedule-title"
            >
              <h3 id="vendty-schedule-title" className="font-semibold">
                Cuándo actualizar y qué días revisar
              </h3>
              <Schedule
                key={`${connection.enabled}-${connection.scheduleKind}-${connection.hourLocal}-${connection.minuteLocal}-${connection.weekday}-${connection.intervalHours}-${connection.lookbackDays}-${connection.coverageStart || connection.coverage?.start}`}
                connection={connection}
                busy={busy}
                submit={(values) =>
                  run(
                    () => configure({ businessId, ...values }),
                    values.enabled
                      ? "Programación guardada. Las actualizaciones automáticas están activas."
                      : "Programación guardada. Las actualizaciones automáticas están pausadas.",
                  )
                }
              />
            </section>
            <Coverage
              coverage={connection.coverage}
              busy={busy}
              retry={(runId) =>
                run(
                  () => retry({ businessId, runId }),
                  "Actualización solicitada de nuevo. Se usará el reporte existente si está disponible.",
                )
              }
            />
            <section
              className="grid gap-4 border-t pt-5"
              aria-labelledby="vendty-manual-title"
            >
              <h3 id="vendty-manual-title" className="font-semibold">
                Actualizar un período ahora
              </h3>
              <ManualRun
                busy={busy || Boolean(activeRun)}
                submitting={busy && feedbackTarget === "manual"}
                activeRun={activeRun}
                message={feedbackTarget === "manual" ? message : ""}
                error={feedbackTarget === "manual" ? error : ""}
                submit={(range) =>
                  run(
                    () => runNow({ businessId, ...range }),
                    "Reporte encolado correctamente. Puedes seguir su avance en «Últimas actualizaciones».",
                    "manual",
                  )
                }
              />
            </section>
            <details className="border-t pt-5">
              <summary className="mb-4 cursor-pointer font-semibold">
                Cambiar correo o contraseña de Vendty
              </summary>
              {connectForm}
            </details>
          </>
        ) : (
          connectForm
        )}
        <Alert className="cloud-notice" role="note">
          <AlertDescription>
            <div className="grid gap-2">
              {connection?.workerMode === "fargate" ? (
                <p>
                  {connection.cloudReady
                    ? "Descarga automática en línea. No necesitas dejar el computador encendido."
                    : "Servicio de descarga pendiente de configurar. Contacta al administrador."}
                </p>
              ) : connection ? (
                <p>
                  Mantén encendido el equipo y abierto el servicio de descarga.
                  Si no comienza, contacta al administrador.
                </p>
              ) : (
                <p>Conecta Vendty para programar las actualizaciones.</p>
              )}
              <p>
                Vendty puede enviar los reportes por correo. Esta conexión no
                modifica ventas ni cierra caja.
              </p>
            </div>
          </AlertDescription>
        </Alert>
        {connection?.runs?.length > 0 && (
          <section className="grid gap-3" aria-labelledby="vendty-runs-title">
            <h3 id="vendty-runs-title" className="font-semibold">
              Últimas actualizaciones
            </h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Solicitada</TableHead>
                  <TableHead>Período del reporte</TableHead>
                  <TableHead>Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {connection.runs.map((item) => (
                  <TableRow key={item._id}>
                    <TableCell>{dateTime(item.createdAt)}</TableCell>
                    <TableCell>
                      {item.from} — {item.to}
                    </TableCell>
                    <TableCell>
                      <RunStatus item={item} />
                      {item.error && (
                        <p className="max-w-lg whitespace-normal text-destructive">
                          {item.error}
                        </p>
                      )}
                      {item.cloudError && (
                        <p className="max-w-lg whitespace-normal text-destructive">
                          {item.cloudError}
                        </p>
                      )}
                      {(item.canRetry ??
                        (item.status === "failed" && item.jobUuid)) && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            run(
                              () => retry({ businessId, runId: item._id }),
                              item.jobUuid
                                ? "Descarga reanudada. Se usará el reporte ya solicitado en Vendty."
                                : "Actualización solicitada de nuevo.",
                            )
                          }
                        >
                          {item.jobUuid
                            ? "Reanudar descarga"
                            : "Volver a intentar"}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        )}
        {message && feedbackTarget !== "manual" && (
          <Alert className="cloud-notice" role="status">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
        {error && feedbackTarget !== "manual" && (
          <Alert variant="destructive" className="cloud-error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {connection &&
          (confirmDisconnect ? (
            <div className="cloud-confirm">
              <strong>¿Desconectar Vendty?</strong>
              <p>
                Se cancelarán las actualizaciones en curso y las próximas. Los
                datos ya disponibles se conservarán.
              </p>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={async () => {
                  if (
                    await run(
                      () => disconnect({ businessId }),
                      "Vendty desconectado.",
                    )
                  )
                    setConfirmDisconnect(false);
                }}
              >
                Confirmar desconexión
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setConfirmDisconnect(false)}
              >
                Cancelar
              </Button>
            </div>
          ) : (
            <Button
              variant="destructive-outline"
              className="justify-self-start"
              disabled={busy}
              onClick={() => setConfirmDisconnect(true)}
            >
              Desconectar Vendty
            </Button>
          ))}
      </div>
    </Card>
  );
}
