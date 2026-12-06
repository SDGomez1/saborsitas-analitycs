"use client";

import { SlidersHorizontal, X } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect } from "./ui/native-select";
import { formatDay } from "../lib/analytics-display.mjs";

export default function SummaryToolbar({
  filters,
  selection,
  options,
  business,
  dashboard,
  onRangeChange,
  onRecentDays,
  onSelectionChange,
  onOptionsChange,
  onReset,
}) {
  const chips = [
    selection.hour && {
      key: "hour",
      label: `Hora: ${selection.hour}:00–${selection.hour}:59`,
      reset: "",
    },
    selection.warehouse && {
      key: "warehouse",
      label: `Almacén: ${selection.warehouse}`,
      reset: "",
    },
    selection.payment && {
      key: "payment",
      label: `Pago: ${selection.payment}`,
      reset: "",
    },
    selection.scope !== "all" && {
      key: "scope",
      label:
        selection.scope === "external"
          ? "Sin consumo de empleados"
          : "Solo consumo de empleados",
      reset: "all",
    },
  ].filter(Boolean);
  const warehouseOptions = [
    ...new Set(
      [...(dashboard?.warehouses ?? []), selection.warehouse].filter(Boolean),
    ),
  ];
  const paymentOptions = [
    ...new Set(
      [...(dashboard?.paymentsOptions ?? []), selection.payment].filter(
        Boolean,
      ),
    ),
  ];
  return (
    <section
      className="summary-controls"
      aria-label="Período, comparación y filtros del resumen"
    >
      <div className="summary-controls-main">
        <div className="summary-date-fields">
          <div>
            <Label htmlFor="summary-from">Desde</Label>
            <Input
              id="summary-from"
              type="date"
              value={filters.from}
              max={business.to || undefined}
              onChange={(event) => onRangeChange("from", event.target.value)}
            />
          </div>
          <span aria-hidden="true" className="summary-date-separator">
            —
          </span>
          <div>
            <Label htmlFor="summary-to">Hasta</Label>
            <Input
              id="summary-to"
              type="date"
              value={filters.to}
              max={business.to || undefined}
              onChange={(event) => onRangeChange("to", event.target.value)}
            />
          </div>
        </div>
        <div
          className="summary-preset-buttons"
          role="group"
          aria-label="Períodos rápidos hasta el último registro"
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!business.to}
            onClick={() => onRecentDays(7)}
          >
            7 días
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!business.to}
            onClick={() => onRecentDays(30)}
          >
            30 días
          </Button>
        </div>
        <div className="summary-control-field">
          <Label htmlFor="summary-comparison">Comparar con</Label>
          <NativeSelect
            id="summary-comparison"
            value={options.comparison}
            onChange={(event) =>
              onOptionsChange("comparison", event.target.value)
            }
          >
            <option value="previous">Período anterior</option>
            <option value="none">Sin comparación</option>
          </NativeSelect>
        </div>
        <div className="summary-control-field">
          <Label htmlFor="summary-interval">Agrupar por</Label>
          <NativeSelect
            id="summary-interval"
            value={options.interval}
            onChange={(event) =>
              onOptionsChange("interval", event.target.value)
            }
          >
            <option value="day">Día</option>
            <option value="week">Semana</option>
            <option value="month">Mes</option>
          </NativeSelect>
        </div>
        <div className="summary-control-field">
          <Label htmlFor="summary-breakdown">Desglosar por</Label>
          <NativeSelect
            id="summary-breakdown"
            value={options.breakdown}
            onChange={(event) =>
              onOptionsChange("breakdown", event.target.value)
            }
          >
            <option value="none">Sin desglose</option>
            <option value="warehouse">Almacén</option>
            <option value="payment">Medio de pago</option>
          </NativeSelect>
        </div>
      </div>
      <div className="summary-controls-secondary">
        <p>
          Atajos hasta{" "}
          {business.to
            ? formatDay(business.to)
            : "el último registro disponible"}
          , no hasta hoy.
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={onReset}>
          Restablecer fechas y filtros
        </Button>
      </div>
      <details className="summary-filter-disclosure">
        <summary>
          <SlidersHorizontal size={15} aria-hidden="true" />
          Filtros
          {chips.length > 0 && (
            <span className="summary-filter-count">{chips.length}</span>
          )}
        </summary>
        <div className="summary-filter-fields">
          <div>
            <Label htmlFor="summary-filter-hour">Hora</Label>
            <NativeSelect
              id="summary-filter-hour"
              value={selection.hour}
              onChange={(event) =>
                onSelectionChange("hour", event.target.value)
              }
            >
              <option value="">Todas las horas</option>
              {Array.from({ length: 24 }, (_, i) =>
                String(i).padStart(2, "0"),
              ).map((hour) => (
                <option key={hour} value={hour}>
                  {hour}:00–{hour}:59
                </option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label htmlFor="summary-filter-warehouse">Almacén</Label>
            <NativeSelect
              id="summary-filter-warehouse"
              value={selection.warehouse}
              onChange={(event) =>
                onSelectionChange("warehouse", event.target.value)
              }
            >
              <option value="">Todos los almacenes</option>
              {warehouseOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label htmlFor="summary-filter-payment">Medio de pago</Label>
            <NativeSelect
              id="summary-filter-payment"
              value={selection.payment}
              onChange={(event) =>
                onSelectionChange("payment", event.target.value)
              }
            >
              <option value="">Todos los medios</option>
              {paymentOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label htmlFor="summary-filter-scope">Consumo de empleados</Label>
            <NativeSelect
              id="summary-filter-scope"
              value={selection.scope}
              onChange={(event) =>
                onSelectionChange("scope", event.target.value)
              }
            >
              <option value="all">Incluir todo</option>
              <option value="external">Excluir consumo</option>
              <option value="internal">Solo consumo</option>
            </NativeSelect>
          </div>
        </div>
      </details>
      {chips.length > 0 && (
        <div className="summary-filter-chips" aria-label="Filtros aplicados">
          {chips.map((chip) => (
            <Button
              key={chip.key}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onSelectionChange(chip.key, chip.reset)}
              aria-label={`Quitar filtro: ${chip.label}`}
            >
              {chip.label}
              <X size={12} aria-hidden="true" />
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
