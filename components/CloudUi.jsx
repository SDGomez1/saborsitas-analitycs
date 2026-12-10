"use client";
import { Component } from "react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import {
  Table as UITable,
  TableRow,
  TableHead,
  TableHeader,
  TableBody,
} from "./ui/table";
import { ChartNoAxesCombined, Info, TriangleAlert } from "lucide-react";
import ProductSortHeader from "./ProductSortHeader.jsx";
export const integer = new Intl.NumberFormat("es-CO", {
  maximumFractionDigits: 2,
});
export const statuses = {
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
export function margin(profit, net) {
  const denominator = BigInt(net ?? "0");
  if (denominator <= 0n) return "No disponible";
  const numerator = BigInt(profit ?? "0");
  const hundredths = (numerator * 10000n) / denominator;
  return `${hundredths < 0n ? "-" : ""}${hundredths < 0n ? -hundredths / 100n : hundredths / 100n},${String((hundredths < 0n ? -hundredths : hundredths) % 100n).padStart(2, "0")} %`;
}
export function percentage(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${integer.format(value * 100)} %`
    : "No disponible";
}
export function dateTime(value) {
  return value
    ? new Intl.DateTimeFormat("es-CO", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/Bogota",
      }).format(new Date(value))
    : "Todavía no se ha actualizado";
}
export function errorText(error, fallback) {
  return typeof error?.data === "string" ? error.data : fallback;
}
export function Status({ value }) {
  return (
    <Badge variant="secondary" className={`cloud-status cloud-status-${value}`}>
      {statuses[value] ?? value}
    </Badge>
  );
}
export function Notice({ children, kind = "notice" }) {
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
export function Empty({ title, children }) {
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
export function Table({ headers, children, sort, onSort, sortKeys }) {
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
export class CloudBoundary extends Component {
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
