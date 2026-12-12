"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { useBaselineDraft } from "./BaselineDraft.jsx";
import { Pencil, Plus } from "lucide-react";
import { api } from "../convex/_generated/api";
import { businessDay } from "../lib/vendty-schedule.mjs";
import {
  formatDay,
  formatProductName,
  formatQuantity,
} from "../lib/analytics-display.mjs";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect } from "./ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

const normalize = (text) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function saveError(error) {
  return typeof error?.data === "string"
    ? error.data
    : "No se pudo guardar. Intenta de nuevo.";
}

function WarehouseSetup({ businessId, warehouses }) {
  const configure = useMutation(api.inventory.configure);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    const warehouse = new FormData(event.currentTarget).get("warehouse").trim();
    if (
      !warehouse ||
      !window.confirm(
        `¿Usar «${warehouse}» como bodega permanente del inventario?`,
      )
    )
      return;
    setSaving(true);
    try {
      await configure({
        businessId,
        warehouse,
        enabled: false,
        targetDays: 3,
        initialSetup: true,
      });
    } catch (failure) {
      setError(saveError(failure));
      setSaving(false);
    }
  }

  return (
    <Card className="cloud-card p-6!">
      <h2>Inventarios base</h2>
      <p>
        {warehouses.length
          ? "Elige la bodega de Vendty donde recibes los productos."
          : "No hay bodegas importadas. Escribe el nombre exacto que aparece en Vendty."}{" "}
        Una vez guardada, no podrás cambiar la bodega de este historial.
      </p>
      <form className="mt-4 grid max-w-md gap-3" onSubmit={submit}>
        <Label htmlFor="baseline-warehouse">Bodega de recepción</Label>
        {warehouses.length ? (
          <NativeSelect
            id="baseline-warehouse"
            name="warehouse"
            required
            defaultValue=""
            disabled={saving}
          >
            <option value="" disabled>
              Selecciona una bodega
            </option>
            {warehouses.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </NativeSelect>
        ) : (
          <Input
            id="baseline-warehouse"
            name="warehouse"
            required
            maxLength={200}
            disabled={saving}
          />
        )}
        <p className="text-sm text-muted-foreground">
          Cobertura inicial de 3 días, con sincronización automática de
          inventario desactivada.
        </p>
        {error && <p role="alert">{error}</p>}
        <Button disabled={saving}>Guardar bodega</Button>
      </form>
    </Card>
  );
}

function Review({
  draft,
  changes,
  names,
  counts,
  warehouse,
  onBack,
  onConfirm,
  saving,
  error,
}) {
  const current = new Map(
    counts
      .filter((row) => row.day === draft.day)
      .map((row) => [row.code, row.quantity]),
  );
  const stale =
    (draft.create && current.size > 0) ||
    changes.some((row) => (current.get(row.code) ?? null) !== row.previous);
  const later = new Set(
    counts.filter((row) => row.day > draft.day).map((row) => row.code),
  );
  const original = new Map(draft.rows.map((row) => [row.code, row.previous]));
  const uncounted = draft.rows.filter((row) => !row.value.trim()).length;
  const unverified = changes.some((row) => !names.has(row.code));
  return (
    <Card className="cloud-card min-w-0 p-4! sm:p-6!">
      <h2>Revisar inventario base</h2>
      <p className="mb-3">
        <strong>{warehouse}</strong> · {formatDay(draft.day)} a las 00:00 de
        Bogotá
      </p>
      <p>
        {changes.length === 1
          ? "Se guardará 1 producto."
          : `Se guardarán ${changes.length} productos.`}{" "}
        Los demás conservarán sus conteos.
      </p>
      {uncounted > 0 && (
        <p className="mt-2 text-sm">
          {uncounted === 1
            ? "1 producto queda sin contar"
            : `${uncounted} productos quedan sin contar`}{" "}
          en esta fecha. Para registrar existencias agotadas, vuelve a editar y
          escribe 0.
        </p>
      )}
      {unverified && (
        <p role="status" className="mt-2 text-sm font-medium">
          Verifica los códigos sin nombre. No aparecen en el catálogo actual de
          esta bodega.
        </p>
      )}
      {changes.some((row) => later.has(row.code)) && (
        <p className="mt-2 text-sm">
          Hay conteos posteriores. Cada cambio afecta el saldo hasta el
          siguiente conteo del producto.
        </p>
      )}
      <div className="my-4 max-h-[50dvh] overflow-y-auto">
        <Table aria-label="Cambios por confirmar">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Producto</TableHead>
              <TableHead scope="col" className="text-right">
                Antes
              </TableHead>
              <TableHead scope="col" className="text-right">
                Ahora
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {changes.map(({ code, previous, quantity }) => (
              <TableRow key={code}>
                <TableCell className="whitespace-normal wrap-anywhere">
                  <strong>{names.get(code) ?? code}</strong>
                  {names.has(code) && <small className="block">{code}</small>}
                  {original.get(code) !== previous && (
                    <small className="block text-destructive">
                      Cambió mientras editabas. Verifica el valor actual.
                    </small>
                  )}
                  {later.has(code) && (
                    <small className="block">Tiene un conteo posterior</small>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {previous === null ? "Sin conteo" : formatQuantity(previous)}
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {formatQuantity(quantity)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {!saving && (stale || error) && (
        <p role="alert" className="mb-3 text-destructive">
          {stale
            ? "El inventario cambió. Vuelve a editar y revisa los valores actualizados."
            : error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={saving} onClick={onBack}>
          Volver a editar
        </Button>
        <Button disabled={saving || stale} onClick={onConfirm}>
          {saving ? "Guardando…" : "Confirmar y guardar"}
        </Button>
      </div>
    </Card>
  );
}

export default function InventoryBaselines({ businessId, onSaved }) {
  const data = useQuery(api.inventory.baselines, { businessId });
  const save = useMutation(api.inventory.saveBaseline);
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useBaselineDraft();
  const [review, setReview] = useState(null);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  if (data === undefined)
    return <p role="status">Consultando inventarios base…</p>;
  if (!data.warehouse)
    return (
      <WarehouseSetup businessId={businessId} warehouses={data.warehouses} />
    );

  const days = [...new Set(data.counts.map((row) => row.day))].sort().reverse();
  const day = draft && !draft.create ? draft.day : selected || days[0];
  const counts = data.counts.filter((row) => row.day === day);
  const names = new Map(
    data.catalog.map(({ code, name }) => [code, formatProductName(name)]),
  );
  const rows = draft?.rows ?? counts;
  const duplicate = draft?.create && days.includes(draft.day);
  const query = normalize(search);
  const filtered = rows.filter(({ code }) =>
    normalize(`${names.get(code) ?? ""} ${code}`).includes(query),
  );
  const manualCode = !names.size ? search.trim() : "";
  const dirty = draft?.rows.some(
    (row) => row.value !== String(row.previous ?? ""),
  );

  function reset() {
    setDraft(null);
    setReview(null);
    setError("");
    setMessage("");
    setSearch("");
  }

  function start(create) {
    reset();
    const existing = new Map(
      create ? [] : counts.map((row) => [row.code, row.quantity]),
    );
    const codes = new Set([
      ...existing.keys(),
      ...names.keys(),
      ...data.counts.map((row) => row.code),
    ]);
    const rows = [...codes].map((code) => ({
      code,
      previous: existing.get(code) ?? null,
      value: String(existing.get(code) ?? ""),
    }));
    if (!create) setSelected(day);
    const today = businessDay();
    const newDay = days.includes(today) ? "" : today;
    setDraft({ create, day: create ? newDay : day, rows });
  }

  function prepareReview(event) {
    event.preventDefault();
    if (
      !draft ||
      saving ||
      duplicate ||
      !draft.day ||
      draft.day > businessDay()
    )
      return;
    const current = new Map(counts.map((row) => [row.code, row.quantity]));
    const changes = [];
    for (const { code, value, previous } of draft.rows) {
      const text = value.trim();
      if (!text && previous === null) continue;
      const quantity = Number(text.replace(",", "."));
      if (!/^\d+([.,]\d{1,6})?$/.test(text) || quantity > 100000000) {
        setSearch(code);
        setError(
          !text
            ? `El producto ${code} ya tiene un conteo. Conserva su cantidad o escribe 0 si se agotó.`
            : `Revisa la cantidad de ${code}. Usa un número entre 0 y 100.000.000 con hasta seis decimales.`,
        );
        return;
      }
      if (quantity === previous) continue;
      const before = draft.create ? null : (current.get(code) ?? null);
      if (quantity !== before)
        changes.push({ code, quantity, previous: before });
    }
    if (!changes.length) {
      setError("Ingresa al menos una cantidad nueva o modifica un conteo.");
      return;
    }
    setError("");
    setReview(changes);
  }

  async function confirmSave() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await save({
        businessId,
        day: draft.day,
        create: draft.create,
        changes: review,
      });
      reset();
      setSelected(draft.day);
      onSaved();
      setMessage(
        `Inventario base del ${formatDay(draft.day)} guardado. El saldo se actualizará cuando las ventas cubran esa fecha.`,
      );
    } catch (failure) {
      setError(saveError(failure));
    } finally {
      setSaving(false);
    }
  }

  if (review)
    return (
      <Review
        draft={draft}
        changes={review}
        names={names}
        counts={data.counts}
        warehouse={data.warehouse}
        onBack={() => {
          setReview(null);
          setError("");
        }}
        onConfirm={confirmSave}
        saving={saving}
        error={error}
      />
    );

  return (
    <Card className="cloud-card min-w-0 p-4! sm:p-6!">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2>
            {draft
              ? draft.create
                ? "Nuevo inventario base"
                : "Editar inventario base"
              : "Inventarios base"}
          </h2>
          <p>
            {data.warehouse} · Conteos al inicio del día, a las 00:00 de Bogotá.
          </p>
        </div>
        {!draft && (
          <Button onClick={() => start(true)}>
            <Plus aria-hidden="true" />
            Nuevo inventario base
          </Button>
        )}
      </div>
      {!draft && !days.length ? (
        <p role="status" className="mt-5">
          Aún no hay inventarios base. Registra el primer conteo físico de la
          bodega.
        </p>
      ) : (
        <form onSubmit={prepareReview}>
          <div className="my-5 flex flex-wrap items-end gap-4">
            <div className="grid w-full gap-2 sm:w-60">
              <Label htmlFor="baseline-day">Fecha de inicio</Label>
              {draft ? (
                <Input
                  id="baseline-day"
                  type="date"
                  required
                  max={businessDay()}
                  value={draft.day}
                  disabled={!draft.create || saving}
                  onChange={(event) =>
                    setDraft({ ...draft, day: event.target.value })
                  }
                />
              ) : (
                <NativeSelect
                  id="baseline-day"
                  value={day}
                  onChange={(event) => {
                    reset();
                    setSelected(event.target.value);
                  }}
                >
                  {days.map((value) => (
                    <option key={value} value={value}>
                      {formatDay(value)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </div>
            <div className="grid min-w-0 flex-1 basis-56 gap-2">
              <Label htmlFor="baseline-search">Buscar producto o código</Label>
              <Input
                type="search"
                id="baseline-search"
                value={search}
                maxLength={200}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.preventDefault();
                }}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            {!draft && (
              <Button
                type="button"
                variant="outline"
                onClick={() => start(false)}
              >
                <Pencil aria-hidden="true" />
                Editar inventario
              </Button>
            )}
          </div>
          {message && (
            <p role="status" className="mb-3 cloud-gain">
              {message}
            </p>
          )}
          {draft ? (
            <>
              <p className="text-sm text-muted-foreground">
                Para un conteo al cierre, usa la fecha del día siguiente. Deja
                en blanco los productos sin contar. Escribe 0 si no quedan
                unidades. Usa coma o punto decimal, sin separadores de miles.
                {!names.size &&
                  " Sin catálogo importado, escribe el código exacto de Vendty en el buscador para agregarlo."}
              </p>
              <div className="my-4 flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={
                    saving ||
                    duplicate ||
                    !draft.day ||
                    draft.day > businessDay() ||
                    !dirty
                  }
                >
                  Revisar cambios
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => {
                    if (
                      !dirty ||
                      window.confirm("¿Descartar los cambios sin guardar?")
                    )
                      reset();
                  }}
                >
                  Cancelar
                </Button>
              </div>
              {!draft.day && (
                <p role="status">Elige la fecha de inicio para continuar.</p>
              )}
              {draft.day > businessDay() && (
                <p role="alert">Elige una fecha hasta hoy.</p>
              )}
              {duplicate && (
                <p role="alert">
                  Ya existe un inventario para esta fecha. Elige otra fecha o
                  cancela para editar el existente.
                </p>
              )}
              {error && (
                <p role="alert" className="mb-3 text-destructive">
                  {error}
                </p>
              )}
            </>
          ) : (
            <p className="mb-3 text-sm text-muted-foreground">
              {counts.length === 1
                ? "1 producto contado"
                : `${counts.length} productos contados`}
            </p>
          )}
          <div className="max-h-[60dvh] overflow-y-auto">
            <Table aria-label="Productos del inventario base">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Producto</TableHead>
                  <TableHead scope="col" className="text-right">
                    Unidades
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => {
                  const name = names.get(row.code);
                  return (
                    <TableRow key={row.code}>
                      <TableCell className="whitespace-normal wrap-anywhere">
                        <strong>{name ?? row.code}</strong>
                        {name && (
                          <small className="block text-muted-foreground">
                            {row.code}
                          </small>
                        )}
                        {!draft && (
                          <small className="block text-muted-foreground">
                            {row.reason}
                          </small>
                        )}
                      </TableCell>
                      <TableCell className="w-32 text-right tabular-nums">
                        {draft ? (
                          <Input
                            aria-label={`Unidades de ${name ? name + " " : ""}${row.code}`}
                            inputMode="decimal"
                            className="min-w-24 text-right"
                            placeholder="—"
                            value={row.value}
                            disabled={saving}
                            onChange={(event) => {
                              setError("");
                              const value = event.target.value;
                              setDraft({
                                ...draft,
                                rows: rows.map((item) =>
                                  item === row ? { ...item, value } : item,
                                ),
                              });
                            }}
                          />
                        ) : (
                          formatQuantity(row.quantity)
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          {!filtered.length && (
            <div className="mt-4 grid justify-items-start gap-3">
              <p role="status">
                {draft && !rows.length
                  ? "Escribe un código Vendty en el buscador para agregar el primer producto."
                  : "No hay productos con esa búsqueda."}
              </p>
            </div>
          )}
          {draft &&
            manualCode &&
            !rows.some((row) => row.code === manualCode) && (
              <Button
                type="button"
                variant="outline"
                className="mt-3 max-w-full whitespace-normal wrap-anywhere"
                disabled={saving}
                onClick={() =>
                  setDraft({
                    ...draft,
                    rows: [
                      { code: manualCode, previous: null, value: "" },
                      ...rows,
                    ],
                  })
                }
              >
                <Plus aria-hidden="true" />
                Agregar código Vendty «{manualCode}»
              </Button>
            )}
        </form>
      )}
    </Card>
  );
}
