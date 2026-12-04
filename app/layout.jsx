import './globals.css';

export const metadata = {
  title: 'Sabrositas | Ventas y margen bruto',
  description: 'Análisis de ventas, productos y margen bruto a partir del reporte de transacciones.'
};

export default function RootLayout({children}) {
  return <html lang="es"><body>{children}</body></html>;
}
