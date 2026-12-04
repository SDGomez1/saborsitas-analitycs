import { Card } from "@/components/ui/card";
import CloudApp from "../components/CloudApp.jsx";

export default function Page() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL)
    return (
      <main className="cloud-shell">
        <Card className="cloud-card cloud-empty">
          <h1>Conecta tu espacio de trabajo</h1>
          <p>
            La conexión del servicio todavía no está configurada. Completa la
            configuración para comenzar.
          </p>
        </Card>
      </main>
    );
  return <CloudApp />;
}
