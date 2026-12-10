"use client";
import { useRef, useState } from "react";
import { useAction, useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "../convex/_generated/api";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Input } from "./ui/input";
import { Badge } from "./ui/badge";
import { FileSpreadsheet } from "lucide-react";
import {
  integer,
  dateTime,
  errorText,
  Notice,
  Empty,
  Status,
} from "./CloudUi.jsx";
import PageHeading from "./PageHeading.jsx";
import { useBusiness } from "./BusinessContext.jsx";
export default function ImportsScreen() {
  const { business, settings } = useBusiness();
  return (
    <>
      <PageHeading title="Reportes" />
      <Imports businessId={business._id} settings={settings} />
    </>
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
