"use client";

import { DayPicker } from "react-day-picker";
import { es } from "react-day-picker/locale";
import { cn } from "cn";

export function Calendar({ className, ...props }) {
  return (
    <DayPicker
      locale={es}
      weekStartsOn={1}
      showOutsideDays
      className={cn("range-calendar", className)}
      {...props}
    />
  );
}
