import { Card } from "@/components/ui/card";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { fetchQuery } from "convex/nextjs";
import { nextAuth } from "../../lib/auth-nextjs.js";
import { api } from "../../convex/_generated/api";
import Dashboard from "../../components/Dashboard.jsx";

export default async function LocalPage() {
  await connection();
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) redirect("/signin");
  const token = await nextAuth.convexAuthNextjsAccessToken();
  if (!token) redirect("/signin");
  const permitted = await fetchQuery(
    api.settings.localReportAccess,
    {},
    { token },
  );
  if (!permitted)
    return (
      <main className="cloud-shell">
        <Card className="cloud-card cloud-empty">
          <h1>Reporte local restringido</h1>
          <p>
            Este archivo está disponible únicamente para su propietario
            autorizado.
          </p>
          <a className="cloud-link" href="/">
            Volver al espacio de trabajo
          </a>
        </Card>
      </main>
    );
  let contents;
  try {
    contents = await readFile(
      path.join(process.cwd(), "data", "transactions.json"),
      "utf8",
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return (
      <main className="cloud-shell">
        <Card className="cloud-card cloud-empty">
          <h1>No hay un reporte cargado</h1>
          <p>
            Importa el reporte de transacciones local y vuelve a cargar esta
            página.
          </p>
        </Card>
      </main>
    );
  }
  return (
    <>
      <div className="cloud-local-banner">
        <a href="/">Volver al espacio de trabajo</a>
        <span>
          Reporte local de referencia · independiente de las importaciones
        </span>
      </div>
      <div className="legacy-dashboard">
        <Dashboard data={JSON.parse(contents)} />
      </div>
    </>
  );
}
