"use client";

import { useState } from "react";
import { Popover } from "radix-ui";
import { CalendarDays, ChevronDown } from "lucide-react";
import { Button } from "./ui/button";
import { Calendar } from "./ui/calendar";
import { formatDay } from "../lib/analytics-display.mjs";

const parseDay = (day) => (day ? new Date(`${day}T12:00:00`) : undefined);
const dayString = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export default function DateRangePicker({
  from,
  to,
  lastDay,
  firstDay,
  maxDay = lastDay,
  minDay,
  disabled = false,
  annualPresets = false,
  onChange,
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState();
  const [month, setMonth] = useState();
  const anchor = parseDay(lastDay || to);
  const apply = (range) => {
    if (!range?.from || !range?.to) return;
    onChange({
      from:
        minDay && dayString(range.from) < minDay
          ? minDay
          : dayString(range.from),
      to: minDay && dayString(range.to) < minDay ? minDay : dayString(range.to),
    });
    setOpen(false);
  };
  const preset = (kind) => {
    if (!anchor) return;
    const end = new Date(anchor);
    const start = new Date(anchor);
    if (kind === "week") {
      end.setDate(end.getDate() - ((end.getDay() + 6) % 7) - 1);
      start.setTime(end.getTime());
      start.setDate(start.getDate() - 6);
    } else if (kind === "month") {
      start.setDate(1);
      start.setMonth(start.getMonth() - 1);
      end.setDate(0);
    } else if (kind === "year") {
      start.setMonth(0, 1);
    } else if (kind === "previousYear") {
      start.setFullYear(anchor.getFullYear() - 1, 0, 1);
      end.setFullYear(anchor.getFullYear() - 1, 11, 31);
    } else if (kind === "all") {
      start.setTime((parseDay(firstDay) || anchor).getTime());
    } else start.setDate(start.getDate() - Number(kind) + 1);
    apply({ from: start, to: end });
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(value) => {
        if (value) {
          setDraft({ from: parseDay(from), to: parseDay(to) });
          setMonth(parseDay(from) || anchor);
        }
        setOpen(value);
      }}
    >
      <Popover.Trigger asChild>
        <Button
          type="button"
          disabled={disabled}
          id="summary-date-range"
          variant="outline"
          className="summary-date-trigger"
        >
          <CalendarDays aria-hidden="true" />
          {from && to
            ? `${formatDay(from)} – ${formatDay(to)}`
            : "Seleccionar fechas"}
          <ChevronDown aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="summary-date-popover"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Seleccionar rango de fechas"
        >
          <div
            className="summary-date-presets"
            role="group"
            aria-label="Períodos rápidos"
          >
            {[
              ["7", "Últimos 7 días"],
              ["30", "Últimos 30 días"],
              ["week", "Semana pasada"],
              ["month", "Mes pasado"],
              ...(annualPresets
                ? [
                    ["year", `Año ${anchor?.getFullYear() ?? "actual"}`],
                    [
                      "previousYear",
                      anchor
                        ? `Año ${anchor.getFullYear() - 1}`
                        : "Año anterior",
                    ],
                  ]
                : []),
              ["all", "Todo el período"],
            ]
              .filter(([key]) => key !== "all" || firstDay)
              .map(([key, label]) => (
                <Button
                  type="button"
                  key={key}
                  variant="ghost"
                  size="sm"
                  disabled={!anchor}
                  onClick={() => preset(key)}
                >
                  {label}
                </Button>
              ))}
          </div>
          <Calendar
            mode="range"
            selected={draft}
            onSelect={setDraft}
            resetOnSelect
            required
            month={month}
            onMonthChange={setMonth}
            disabled={[
              ...(maxDay ? [{ after: parseDay(maxDay) }] : []),
              ...(minDay ? [{ before: parseDay(minDay) }] : []),
            ]}
            autoFocus
          />
          <div className="summary-date-footer">
            <Popover.Close asChild>
              <Button type="button" variant="ghost" size="sm">
                Cancelar
              </Button>
            </Popover.Close>
            <Button
              type="button"
              size="sm"
              disabled={!draft?.from || !draft?.to}
              onClick={() => apply(draft)}
            >
              Aplicar rango
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
