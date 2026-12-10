"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "../convex/_generated/api";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "./ui/sheet";
import {
  ChartNoAxesCombined,
  ChartColumn,
  Boxes,
  ShoppingBasket,
  ReceiptText,
  Files,
  Plug,
  LogOut,
  Menu,
} from "lucide-react";
import { CloudBoundary, Notice } from "./CloudUi.jsx";
import { BusinessProvider, useBusiness } from "./BusinessContext.jsx";
import { useRouteSearchParams } from "./useRouteSearchParams";
import { signInHref } from "../lib/auth-return.mjs";
import { salesHref, sectionPaths } from "../lib/sales-navigation.mjs";
const navigationGroups = [
  {
    label: "Datos",
    views: [
      ["summary", "Resumen"],
      ["products", "Productos"],
      ["baskets", "Compras conjuntas"],
      ["invoices", "Facturas"],
      ["inventory", "Inventario"],
    ],
  },
  {
    label: "Configuración",
    views: [
      ["imports", "Reportes"],
      ["connections", "Conexiones"],
    ],
  },
];
const viewIcons = {
  summary: ChartColumn,
  products: Boxes,
  baskets: ShoppingBasket,
  invoices: ReceiptText,
  imports: Files,
  inventory: Boxes,
  connections: Plug,
};
export default function BusinessApp({ children }) {
  return (
    <CloudBoundary>
      <BusinessEntry>{children}</BusinessEntry>
    </CloudBoundary>
  );
}

function BusinessEntry({ children }) {
  const pathname = usePathname();
  const searchParams = useRouteSearchParams();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const business = useQuery(
    api.businesses.current,
    isAuthenticated ? {} : "skip",
  );
  const settings = useQuery(api.settings.status, {});
  if (
    isLoading ||
    (isAuthenticated && (business === undefined || settings === undefined))
  )
    return (
      <main className="cloud-shell">
        <Card className="cloud-card cloud-empty" role="status">
          <span className="cloud-eyebrow">SABROSITAS</span>
          <h1>Abriendo tu espacio…</h1>
        </Card>
      </main>
    );
  if (!isAuthenticated)
    return (
      <main className="cloud-shell">
        <Card className="cloud-card cloud-empty">
          <h1>Tu sesión ha finalizado</h1>
          <Link
            className="cloud-link"
            href={signInHref(`${pathname}?${searchParams}`)}
          >
            Iniciar sesión
          </Link>
        </Card>
      </main>
    );
  return business ? (
    <BusinessProvider
      key={business._id}
      business={business}
      settings={settings}
    >
      <ApplicationShell>{children}</ApplicationShell>
    </BusinessProvider>
  ) : (
    <main className="cloud-shell">
      <Card className="cloud-card cloud-empty">
        <h1>Acceso no disponible</h1>
        <p>Esta cuenta no tiene acceso a Sabrositas.</p>
      </Card>
    </main>
  );
}

function Navigation({ view, hrefFor, onSelect }) {
  return (
    <nav className="cloud-navigation" aria-label="Secciones del negocio">
      {navigationGroups.map((group) => (
        <div
          className="cloud-navigation-group"
          role="group"
          aria-label={group.label}
          key={group.label}
        >
          <span className="cloud-navigation-label" aria-hidden="true">
            {group.label}
          </span>
          {group.views.map(([key, label]) => {
            const Icon = viewIcons[key];
            return (
              <Button
                asChild
                key={key}
                variant="ghost"
                aria-current={view === key ? "page" : undefined}
                aria-controls="workspace-content"
              >
                <Link prefetch={true} href={hrefFor(key)} onNavigate={onSelect}>
                  <Icon aria-hidden="true" />
                  {label}
                </Link>
              </Button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function ApplicationShell({ children }) {
  const { business } = useBusiness();
  const { signOut } = useAuthActions();
  const localAccess = useQuery(api.settings.localReportAccess, {});
  const pathname = usePathname();
  const searchParams = useRouteSearchParams();
  const view = useSelectedLayoutSegment() || "summary";
  const lastInventoryPath = useRef(sectionPaths.inventory);
  if (view === "inventory") lastInventoryPath.current = pathname;
  const hrefFor = (key) =>
    salesHref(
      key === "inventory" ? lastInventoryPath.current : sectionPaths[key],
      searchParams,
      {
        product: "",
        invoice: "",
      },
    );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const focusAfterMenu = useRef(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname, searchParams]);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1051px)");
    const closeMenu = () => {
      focusAfterMenu.current = desktop.matches;
      setMobileMenuOpen(false);
    };
    desktop.addEventListener("change", closeMenu);
    return () => desktop.removeEventListener("change", closeMenu);
  }, []);
  async function logout() {
    try {
      await signOut();
      window.location.assign("/signin");
    } catch {
      setError("No se pudo cerrar la sesión. Inténtalo de nuevo.");
    }
  }
  const selectView = () => {
    if (mobileMenuOpen) {
      focusAfterMenu.current = true;
      setMobileMenuOpen(false);
    }
  };
  return (
    <div className="cloud-app">
      <a className="cloud-skip-link" href="#workspace-content">
        Ir al contenido
      </a>
      <header className="cloud-topbar">
        <div className="cloud-brand-group">
          <Sheet
            open={mobileMenuOpen}
            onOpenChange={(open) => {
              if (open) focusAfterMenu.current = false;
              setMobileMenuOpen(open);
            }}
          >
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="cloud-menu-toggle"
                aria-label="Abrir menú"
              >
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="cloud-mobile-menu"
              onCloseAutoFocus={(event) => {
                if (focusAfterMenu.current) {
                  event.preventDefault();
                  focusAfterMenu.current = false;
                  document.getElementById("workspace-content")?.focus();
                }
              }}
            >
              <SheetHeader>
                <SheetTitle>{business.name}</SheetTitle>
                <SheetDescription>Secciones de tu negocio</SheetDescription>
              </SheetHeader>
              <Navigation view={view} hrefFor={hrefFor} onSelect={selectView} />
            </SheetContent>
          </Sheet>
          <Link className="cloud-brand" href={hrefFor("summary")}>
            <span className="cloud-brand-mark" aria-hidden="true">
              <ChartNoAxesCombined className="size-6" />
            </span>
            <span>
              Sabrositas<small>Análisis de ventas</small>
            </span>
          </Link>
        </div>
        <div className="cloud-account">
          <span>{business.name}</span>
          <Button
            variant="outline"
            className="cloud-logout"
            aria-label="Cerrar sesión"
            onClick={logout}
          >
            <LogOut aria-hidden="true" />
            <span>Cerrar sesión</span>
          </Button>
        </div>
      </header>
      <div className="cloud-workspace">
        <aside className="cloud-sidebar">
          <div className="cloud-workspace-name">
            <span className="cloud-eyebrow">SABROSITAS</span>
            <strong>{business.name}</strong>
          </div>
          <Navigation view={view} hrefFor={hrefFor} onSelect={selectView} />
        </aside>
        <main
          className="cloud-shell cloud-workspace-main"
          id="workspace-content"
          tabIndex={-1}
        >
          <div className="cloud-workspace-content">
            {error && <Notice kind="error">{error}</Notice>}
            {children}
          </div>
          <footer className="cloud-footer">
            <span>
              {business.name} · {business.timezone || "America/Bogota"} · Acceso
              privado
            </span>
            {localAccess && (
              <Link href="/local">Ver reporte local de referencia</Link>
            )}
          </footer>
        </main>
      </div>
    </div>
  );
}
