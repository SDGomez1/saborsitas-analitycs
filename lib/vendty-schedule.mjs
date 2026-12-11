const DAY = 86400000;
export function businessDay(now = Date.now()) {
  return new Date(now - 5 * 3600000).toISOString().slice(0, 10);
}
export function reportRange(days, now = Date.now()) {
  if (!Number.isInteger(days) || days < 1 || days > 31)
    throw new Error("Selecciona entre 1 y 31 días.");
  const end = Date.parse(`${businessDay(now)}T00:00:00Z`);
  return {
    from: new Date(end - days * DAY).toISOString().slice(0, 10),
    to: new Date(end - DAY).toISOString().slice(0, 10),
  };
}
export function manualReportEnd(now = Date.now()) {
  const today = businessDay(now);
  return now >= Date.parse(`${today}T22:00:00-05:00`)
    ? today
    : addDays(today, -1);
}
export function validateRange(
  from,
  to,
  now = Date.now(),
  { manual = false } = {},
) {
  for (const day of [from, to])
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day
    )
      throw new Error("Fechas inválidas.");
  if (
    from > to ||
    to > (manual ? manualReportEnd(now) : reportRange(1, now).to) ||
    Date.parse(to) - Date.parse(from) > 30 * DAY
  )
    throw new Error(
      manual
        ? "Selecciona hasta 31 días. Hoy está disponible desde las 10:00 p. m., hora de Colombia."
        : "Selecciona hasta 31 días completos anteriores a hoy.",
    );
  return { from, to };
}
export function nextDailyRun(hour, now = Date.now()) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23)
    throw new Error("Hora inválida.");
  const at = Date.parse(
    `${businessDay(now)}T${String(hour).padStart(2, "0")}:00:00-05:00`,
  );
  return at > now ? at : at + DAY;
}

export function addDays(day, days) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY)
    .toISOString()
    .slice(0, 10);
}

export function scheduleSettings(row) {
  const settings = {
    scheduleKind: row.scheduleKind ?? "daily",
    hourLocal: row.hourLocal,
    minuteLocal: row.minuteLocal ?? 0,
    weekday: row.weekday ?? 1,
    intervalHours: row.intervalHours ?? 6,
    lookbackDays: row.lookbackDays,
  };
  if (
    !["daily", "weekly", "interval"].includes(settings.scheduleKind) ||
    !Number.isInteger(settings.hourLocal) ||
    settings.hourLocal < 0 ||
    settings.hourLocal > 23 ||
    !Number.isInteger(settings.minuteLocal) ||
    settings.minuteLocal < 0 ||
    settings.minuteLocal > 59 ||
    !Number.isInteger(settings.weekday) ||
    settings.weekday < 0 ||
    settings.weekday > 6 ||
    ![1, 3, 6, 12].includes(settings.intervalHours)
  )
    throw new Error("Programación inválida.");
  reportRange(settings.lookbackDays);
  if (settings.scheduleKind === "weekly" && settings.lookbackDays < 7)
    throw new Error("La consulta semanal necesita al menos siete días.");
  return settings;
}

export function nextScheduledRun(row, now = Date.now()) {
  const s = scheduleSettings(row);
  let at = Date.parse(
    `${businessDay(now)}T${String(s.hourLocal).padStart(2, "0")}:${String(s.minuteLocal).padStart(2, "0")}:00-05:00`,
  );
  if (s.scheduleKind === "interval") {
    const interval = s.intervalHours * 3600000;
    at += Math.floor((now - at) / interval + 1) * interval;
    return at;
  }
  if (s.scheduleKind === "weekly") {
    const day = new Date(`${businessDay(now)}T12:00:00Z`).getUTCDay();
    at += ((s.weekday - day + 7) % 7) * DAY;
    return at > now ? at : at + 7 * DAY;
  }
  return at > now ? at : at + DAY;
}

export function mergeRanges(ranges) {
  const merged = [];
  for (const range of [...ranges].sort(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  )) {
    const last = merged.at(-1);
    if (last && range.from <= addDays(last.to, 1))
      last.to = last.to > range.to ? last.to : range.to;
    else merged.push({ ...range });
  }
  return merged;
}

export function coverageGaps(start, end, ranges) {
  let cursor = start;
  const gaps = [];
  for (const range of mergeRanges(ranges)) {
    if (range.to < cursor || range.from > end) continue;
    if (range.from > cursor)
      gaps.push({ from: cursor, to: addDays(range.from, -1) });
    if (range.to >= cursor) cursor = addDays(range.to, 1);
    if (cursor > end) break;
  }
  if (cursor <= end) gaps.push({ from: cursor, to: end });
  return gaps;
}
