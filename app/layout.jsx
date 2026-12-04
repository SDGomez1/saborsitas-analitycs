import "./theme.css";
import "./globals.css";
import "./cloud.css";
import { nextAuth } from "../lib/auth-nextjs.js";

export const metadata = {
  title: "Sabrositas | Inteligencia de negocio",
  description: "Reportes conectados, ventas y margen bruto en un solo lugar.",
};

export default function RootLayout({ children }) {
  const Provider = nextAuth?.ConvexAuthNextjsServerProvider;
  return (
    <html lang="es">
      <body>{Provider ? <Provider>{children}</Provider> : children}</body>
    </html>
  );
}
