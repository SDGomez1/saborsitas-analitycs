import { Suspense } from "react";
import { Card } from "@/components/ui/card";
import BusinessApp from "../../components/BusinessApp.jsx";

export default function DashboardLayout({ children }) {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL)
    return (
      <main className="cloud-shell">
        <Card className="cloud-card cloud-empty">
          <h1>Estamos preparando el acceso</h1>
          <p>
            La aplicación aún no está lista. Contacta al administrador del
            negocio para que complete la configuración.
          </p>
        </Card>
      </main>
    );
  return (
    <Suspense>
      <BusinessApp>{children}</BusinessApp>
    </Suspense>
  );
}
