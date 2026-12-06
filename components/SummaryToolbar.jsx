"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "./ui/button";
import DateRangePicker from "./DateRangePicker";
import { Label } from "./ui/label";
import { NativeSelect } from "./ui/native-select";

export default function SummaryToolbar({
  filters,
  selection,
  options,
  business,
  dashboard,
  onRangeChange,
  onSelectionChange,
  onOptionsChange,
  onReset,
  minDay,
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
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
        <div className="summary-control-field">
          <Label className="sr-only" htmlFor="summary-date-range">
            Período
          </Label>
          <DateRangePicker
            from={filters.from}
            to={filters.to}
            lastDay={business.to}
            firstDay={business.from}
            minDay={minDay}
            onChange={onRangeChange}
          />
        </div>
        {options && (
          <>
            <div className="summary-control-field">
              <Label className="sr-only" htmlFor="summary-comparison">
                Comparar con
              </Label>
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
              <Label className="sr-only" htmlFor="summary-interval">
                Agrupar por
              </Label>
              <NativeSelect
                id="summary-interval"
                value={options.interval}
                onChange={(event) =>
                  onOptionsChange("interval", event.target.value)
                }
              >
                <option value="day">Por día</option>
                <option value="week">Por semana</option>
                <option value="month">Por mes</option>
              </NativeSelect>
            </div>
            <div className="summary-control-field">
              <Label className="sr-only" htmlFor="summary-breakdown">
                Desglosar por
              </Label>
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
          </>
        )}
        <Button
          type="button"
          variant="outline"
          className="summary-filter-trigger"
          aria-expanded={filtersOpen}
          aria-controls="summary-filter-panel"
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <Plus size={15} aria-hidden="true" />
          Filtros
          {chips.length > 0 && (
            <span className="summary-filter-count">{chips.length}</span>
          )}
        </Button>
      </div>
      <div id="summary-filter-panel" hidden={!filtersOpen}>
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
        <div className="summary-controls-secondary">
          <Button type="button" variant="ghost" size="sm" onClick={onReset}>
            Restablecer fechas y filtros
          </Button>
        </div>
      </div>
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
