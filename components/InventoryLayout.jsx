"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "./ui/button";
import PageHeading from "./PageHeading.jsx";
import { useRouteSearchParams } from "./useRouteSearchParams";
import { salesHref } from "../lib/sales-navigation.mjs";

const links = [
  ["/inventory", "Inventario actual"],
  ["/inventory/baselines", "Inventarios base"],
  ["/inventory/comparison", "Comparar conteos"],
  ["/inventory/cash", "Cierres de caja"],
  ["/inventory/forecast", "Próxima compra"],
  ["/inventory/orders", "Compras por pedido"],
  ["/inventory/metrics", "Análisis de compras"],
];

export default function InventoryLayout({ children }) {
  const pathname = usePathname();
  const params = useRouteSearchParams();
  return (
    <>
      <PageHeading title="Inventario" />
      <nav
        className="mb-4 flex flex-wrap gap-2"
        aria-label="Vistas de inventario"
      >
        {links.map(([href, label]) => (
          <Button
            asChild
            key={href}
            variant={pathname === href ? "default" : "outline"}
          >
            <Link
              prefetch={true}
              href={salesHref(href, params)}
              aria-current={pathname === href ? "page" : undefined}
            >
              {label}
            </Link>
          </Button>
        ))}
      </nav>
      {children}
    </>
  );
}
