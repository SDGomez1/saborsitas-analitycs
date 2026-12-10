"use client";
import Link from "next/link";
import { Upload } from "lucide-react";
import { Button } from "./ui/button";
import { useRouteSearchParams } from "./useRouteSearchParams";
import { salesHref } from "../lib/sales-navigation.mjs";
export default function PageHeading({ title }) {
  const searchParams = useRouteSearchParams();
  return (
    <div className="cloud-title-row">
      <h1>{title}</h1>
      <Button asChild className="cloud-primary">
        <Link prefetch={true} href={salesHref("/imports", searchParams)}>
          <Upload aria-hidden="true" />
          Importar reporte
        </Link>
      </Button>
    </div>
  );
}
