"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../convex/_generated/api";

export default function PasswordSettings() {
  const changePassword = useMutation(api.auth.changePassword);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function submit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (next !== confirmation) {
      setError("La nueva contraseña y su confirmación no coinciden.");
      return;
    }
    setBusy(true);
    try {
      const result = await changePassword({
        currentPassword: current,
        newPassword: next,
        signOutOtherSessions: true,
      });
      if (!result?.success) {
        setError(
          "No se pudo cambiar la contraseña. Revisa la contraseña actual y utiliza al menos 10 caracteres para la nueva.",
        );
        return;
      }
      setCurrent("");
      setNext("");
      setConfirmation("");
      setMessage(
        "Contraseña actualizada. Tendrás que iniciar sesión de nuevo en los otros navegadores o dispositivos.",
      );
    } catch {
      setError(
        "No se pudo cambiar la contraseña. Comprueba los datos e inténtalo de nuevo.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="cloud-card">
      <div className="cloud-section-title">
        <div>
          <h2>Seguridad de tu cuenta</h2>
          <p>
            Elige una contraseña de al menos 10 caracteres. Al cambiarla, se
            cerrará tu sesión en otros navegadores o dispositivos.
          </p>
        </div>
      </div>
      <form className="cloud-password-form" onSubmit={submit}>
        <Label htmlFor="current-password">
          Contraseña actual
          <Input
            id="current-password"
            type="password"
            autoComplete="current-password"
            required
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            disabled={busy}
          />
        </Label>
        <Label htmlFor="new-password">
          Nueva contraseña (mínimo 10 caracteres)
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={256}
            value={next}
            onChange={(event) => setNext(event.target.value)}
            disabled={busy}
          />
        </Label>
        <Label htmlFor="confirm-password">
          Confirmar contraseña
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={256}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            disabled={busy}
          />
        </Label>
        <Button variant="default" className="cloud-primary" disabled={busy}>
          {busy ? "Actualizando…" : "Cambiar contraseña"}
        </Button>
        {error && (
          <Alert variant="destructive" className="cloud-error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {message && (
          <Alert className="cloud-notice" role="status">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
      </form>
    </Card>
  );
}
