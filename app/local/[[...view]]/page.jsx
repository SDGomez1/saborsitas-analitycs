import Link from "next/link";
import { localViewFromSegments } from "../../../lib/local-navigation.mjs";
import { Card } from "@/components/ui/card";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { fetchQuery } from "convex/nextjs";
import { nextAuth } from "../../../lib/auth-nextjs.js";
import { api } from "../../../convex/_generated/api";
import Dashboard from "../../../components/Dashboard.jsx";

export default async function LocalPage({ params }) {
  const { view } = await params;
  const initialView = localViewFromSegments(view);
  if (!initialView) notFound();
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
          <h1>No tienes acceso a este reporte de referencia</h1>
          <p>Solo la cuenta autorizada para este archivo puede consultarlo.</p>
          <Link className="cloud-link" href="/">
            Volver al espacio de trabajo
          </Link>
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
            Pide al administrador que cargue el reporte de referencia y después
            vuelve a abrir esta página.
          </p>
        </Card>
      </main>
    );
  }
  return (
    <>
      <div className="cloud-local-banner">
        <Link href="/">Volver al espacio de trabajo</Link>
        <span>
          Reporte de referencia · no se actualiza con los reportes nuevos
        </span>
      </div>
      <div className="legacy-dashboard">
        <Dashboard data={JSON.parse(contents)} initialView={initialView} />
      </div>
    </>
  );
}
