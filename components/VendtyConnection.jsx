"use client";

import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import { businessDay, reportRange } from "../lib/vendty-schedule.mjs";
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
  queued: "Esperando al ejecutor",
  running: "En ejecución",
  claimed: "Conectando con Vendty",
  requesting: "Solicitando reporte",
  waiting: "Vendty está preparando el Excel",
  uploading: "Archivando Excel",
  importing: "Reporte entregado para importar",
  completed: "Archivo recibido",
  failed: "Requiere atención",
  uncertain: "Comprobar solicitud en Vendty",
  cancelled: "Cancelada",
};

const importLabels = {
  queued: "En cola de importación",
  processing: "Procesando datos",
  published: "Publicado en analíticas",
  failed: "Error de importación",
  quarantined: "Validación pendiente",
  conflict: "Correcciones por revisar",
  superseded: "Incluido en una revisión posterior",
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
  launching: "Iniciando ejecutor en AWS",
  started: "Contenedor iniciado",
  claimed: "Ejecutor conectado",
  completed: "Ejecución de AWS finalizada",
  failed: "No se pudo iniciar el ejecutor",
  stopped: "Contenedor detenido",
  stopping: "Deteniendo contenedor",
};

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
        Las credenciales se guardan cifradas. La contraseña no vuelve a
        mostrarse.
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
        <p className="font-medium">Ventanas recomendadas</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => preset("daily")}
          >
            Diaria · 06:00 · últimos 3 días
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => preset("weekly")}
          >
            Lunes · 06:00 · últimos 14 días
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          La opción diaria incorpora ventas del día anterior y vuelve a revisar
          dos días más para recoger registros tardíos. La semanal usa una semana
          de solapamiento. Aplica una recomendación, elige el estado y guarda
          los cambios.
        </p>
      </div>
      <Label className="grid gap-2" htmlFor="vendty-enabled">
        Estado
        <NativeSelect
          id="vendty-enabled"
          value={enabled ? "enabled" : "paused"}
          disabled={busy}
          onChange={(event) => setEnabled(event.target.value === "enabled")}
        >
          <option value="paused">Pausada</option>
          <option value="enabled">Activa</option>
        </NativeSelect>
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
          ? "Hora de referencia en Colombia"
          : "Hora en Colombia"}
        <Input
          id="vendty-time"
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
        Días completos que volver a revisar
        <Input
          id="vendty-days"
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
      </Label>
      <Label className="grid gap-2" htmlFor="vendty-coverage-start">
        Controlar datos desde
        <Input
          id="vendty-coverage-start"
          type="date"
          max={yesterday}
          disabled={busy}
          value={coverageStart}
          onChange={(event) => setCoverageStart(event.target.value)}
        />
      </Label>
      <div className="grid gap-2 text-sm text-muted-foreground sm:col-span-3">
        {range && range.from <= range.to && (
          <p>
            Ventana de revisión si se ejecutara hoy:{" "}
            <strong className="text-foreground">
              {range.from} a {range.to}
            </strong>
            .
          </p>
        )}
        <p>
          Recomendado para esta frecuencia: {recommendedDays} días. Siempre
          incluye todos los almacenes y categorías, hasta ayer. Las ejecuciones
          durante el día revisan días anteriores; no muestran ventas de hoy.
        </p>
        <p>
          Desde la fecha de control, los períodos sin publicación se recuperan
          en bloques de hasta 31 días. Las facturas repetidas no se suman dos
          veces; las correcciones pueden requerir revisión.
        </p>
        <p>
          Los cambios anteriores a la ventana no se vuelven a consultar
          automáticamente. Revisa el mes anterior después de los ajustes
          contables mensuales.
        </p>
        {coverageStart &&
          connection.coverage?.start &&
          coverageStart > connection.coverage.start && (
            <p className="text-destructive">
              Al adelantar la fecha de control, dejarás de comprobar los días
              anteriores a {coverageStart}.
            </p>
          )}
      </div>
      <Button className="justify-self-start" disabled={busy}>
        Guardar programación
      </Button>
    </form>
  );
}

function ManualRun({ busy, submit }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [validation, setValidation] = useState("");
  const today = businessDay();
  const yesterday = reportRange(1).to;
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        setValidation("");
        if (
          Boolean(from) !== Boolean(to) ||
          (from &&
            (from > to ||
              to >= today ||
              (Date.parse(to) - Date.parse(from)) / 86400000 > 30))
        ) {
          setValidation(
            "Selecciona ambas fechas, hasta ayer y con un máximo de 31 días.",
          );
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
          max={to || yesterday}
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
          max={yesterday}
          disabled={busy}
          onChange={(event) => setTo(event.target.value)}
        />
      </Label>
      <p className="text-muted-foreground sm:col-span-2">
        Deja ambas fechas vacías para usar los días configurados. Puedes
        ejecutar una importación aunque la programación esté pausada.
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
      <Button variant="outline" className="justify-self-start" disabled={busy}>
        Importar ahora
      </Button>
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
          Cobertura publicada
        </h3>
        <Badge variant="secondary">
          {gaps.length
            ? "Hay períodos pendientes"
            : covered.length
              ? "Período cubierto"
              : "Sin cobertura confirmada"}
        </Badge>
      </div>
      <dl className="cloud-details">
        <div>
          <dt>Período controlado</dt>
          <dd>
            {coverage.start} a {coverage.checkedThrough}
          </dd>
        </div>
        <div>
          <dt>Sin huecos desde el inicio hasta</dt>
          <dd>{coverage.through || "Todavía no confirmado"}</dd>
        </div>
      </dl>
      <p className="text-sm text-muted-foreground">
        La cobertura se confirma al publicar un reporte validado, incluidos los
        días sin ventas. Un archivo descargado o pendiente de revisión no
        confirma esas fechas. Los días anteriores al inicio quedan fuera de este
        control.
      </p>
      {gaps.length > 0 && (
        <div className="grid gap-2 rounded-lg border p-4">
          <p className="font-medium">Fechas sin publicación confirmada</p>
          <ul className="grid max-h-48 gap-1 overflow-y-auto text-sm">
            {gaps.map((gap) => (
              <li key={`${gap.from}-${gap.to}`}>
                {gap.from} a {gap.to}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            La programación activa recupera los períodos pendientes. Los
            períodos bloqueados requieren resolver el error o revisar el
            reporte.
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
                    Abre Reportes para revisar la importación.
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
                  Reintentar ejecución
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
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  async function run(operation, success) {
    setBusy(true);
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
          "Credenciales guardadas. El ejecutor comprobará el acceso al reporte al iniciar una importación.",
        )
      }
    />
  );

  return (
    <Card className="cloud-card">
      <div className="cloud-section-title">
        <div>
          <span className="cloud-eyebrow">AUTOMATIZACIÓN VENDTY</span>
          <h2>Exportar facturas (Transacciones)</h2>
          <p>Descarga el Excel y actualiza las analíticas del negocio.</p>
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
                <dt>Última señal del ejecutor</dt>
                <dd>{dateTime(connection.lastWorkerAt)}</dd>
              </div>
              <div>
                <dt>Zona horaria</dt>
                <dd>Colombia · America/Bogota</dd>
              </div>
              <div>
                <dt>Ejecutor</dt>
                <dd>
                  {connection.workerMode === "fargate"
                    ? connection.cloudReady
                      ? "AWS · bajo demanda"
                      : "AWS · configuración pendiente"
                    : "Computador o servidor local"}
                </dd>
              </div>
            </dl>
            <section
              className="grid gap-4"
              aria-labelledby="vendty-schedule-title"
            >
              <h3 id="vendty-schedule-title" className="font-semibold">
                Frecuencia y ventana de revisión
              </h3>
              <Schedule
                key={`${connection.enabled}-${connection.scheduleKind}-${connection.hourLocal}-${connection.minuteLocal}-${connection.weekday}-${connection.intervalHours}-${connection.lookbackDays}-${connection.coverageStart || connection.coverage?.start}`}
                connection={connection}
                busy={busy}
                submit={(values) =>
                  run(
                    () => configure({ businessId, ...values }),
                    "Programación guardada.",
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
                  "Ejecución reanudada. Se conserva el reporte existente cuando está disponible.",
                )
              }
            />
            <section
              className="grid gap-4 border-t pt-5"
              aria-labelledby="vendty-manual-title"
            >
              <h3 id="vendty-manual-title" className="font-semibold">
                Importación manual
              </h3>
              <ManualRun
                busy={busy}
                submit={(range) =>
                  run(
                    () => runNow({ businessId, ...range }),
                    "Importación solicitada. El ejecutor recogerá el trabajo y el estado se actualizará aquí.",
                  )
                }
              />
            </section>
            <details className="border-t pt-5">
              <summary className="mb-4 cursor-pointer font-semibold">
                Actualizar credenciales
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
                    ? "AWS inicia un ejecutor para cada importación y lo detiene al terminar. No necesitas dejar este computador encendido."
                    : "La ejecución en AWS está seleccionada, pero falta completar su configuración. Los trabajos quedarán pendientes hasta que el ejecutor esté disponible."}
                </p>
              ) : connection ? (
                <p>
                  El ejecutor local debe permanecer activo:{" "}
                  <code>npm run automation:vendty</code>.
                </p>
              ) : (
                <p>
                  Después de conectar Vendty podrás configurar la frecuencia y
                  comprobar el ejecutor disponible.
                </p>
              )}
              <p>
                Vendty puede enviar automáticamente por correo los reportes
                solicitados. La automatización no modifica ventas ni realiza
                cierres de caja.
              </p>
            </div>
          </AlertDescription>
        </Alert>
        {connection?.runs?.length > 0 && (
          <section className="grid gap-3" aria-labelledby="vendty-runs-title">
            <h3 id="vendty-runs-title" className="font-semibold">
              Últimas ejecuciones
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
                      <span>{runLabels[item.status] || item.status}</span>
                      {item.importStatus && (
                        <p className="text-muted-foreground">
                          {importLabels[item.importStatus] || item.importStatus}
                        </p>
                      )}
                      {item.cloudStatus && (
                        <p className="text-muted-foreground">
                          {cloudLabels[item.cloudStatus] || item.cloudStatus}
                        </p>
                      )}
                      {item.completedAt && (
                        <p className="text-muted-foreground">
                          {dateTime(item.completedAt)}
                        </p>
                      )}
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
                                : "Ejecución reanudada.",
                            )
                          }
                        >
                          {item.jobUuid
                            ? "Reanudar descarga"
                            : "Reintentar ejecución"}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        )}
        {message && (
          <Alert className="cloud-notice" role="status">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive" className="cloud-error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {connection &&
          (confirmDisconnect ? (
            <div className="cloud-confirm">
              <strong>¿Desconectar Vendty?</strong>
              <p>
                Se detendrán las próximas importaciones. Los datos ya publicados
                se conservarán.
              </p>
              <Button
                variant="outline"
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
                variant="outline"
                disabled={busy}
                onClick={() => setConfirmDisconnect(false)}
              >
                Cancelar
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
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
