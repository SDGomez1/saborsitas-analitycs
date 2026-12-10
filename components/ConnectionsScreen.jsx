"use client";
import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "../convex/_generated/api";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Badge } from "./ui/badge";
import { dateTime, errorText, Notice } from "./CloudUi.jsx";
import PageHeading from "./PageHeading.jsx";
import { useBusiness } from "./BusinessContext.jsx";
import VendtyConnection from "./VendtyConnection.jsx";
import PasswordSettings from "./PasswordSettings.jsx";
const gmailStatuses = {
  connected: "Conectado",
  syncing: "Buscando correos",
  reconnect: "Necesita renovar el permiso de Gmail",
  error: "Revisar conexión",
};
export default function ConnectionsScreen() {
  const { business, settings } = useBusiness();
  return (
    <>
      <PageHeading title="Conexiones" />
      <Connections businessId={business._id} settings={settings} />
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
