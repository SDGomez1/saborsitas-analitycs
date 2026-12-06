import "react-day-picker/style.css";
import "./theme.css";
import "./globals.css";
import "./cloud.css";
import "./restaurant.css";
import "./summary.css";
import "./products.css";
import "./summary-toolbar.css";
import { nextAuth } from "../lib/auth-nextjs.js";

export const metadata = {
  title: "Sabrositas | Análisis de ventas",
  description: "Consulta tus ventas, productos y reportes en un solo lugar.",
};

export default function RootLayout({ children }) {
  const Provider = nextAuth?.ConvexAuthNextjsServerProvider;
  return (
    <html lang="es">
      <body>{Provider ? <Provider>{children}</Provider> : children}</body>
    </html>
  );
}
