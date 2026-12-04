"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  ChartNoAxesCombined,
  Files,
  ShieldCheck,
  History,
  ArrowRight,
  LockKeyhole,
  LoaderCircle,
  TriangleAlert,
} from "lucide-react";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { useSignInWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { api } from "../convex/_generated/api";

export default function SignIn() {
  const { signIn, pending } = useSignInWithUsernamePassword(api.auth);
  const { isAuthenticated } = useConvexAuth();
  const router = useRouter();
  const settings = useQuery(api.settings.status, {});
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (isAuthenticated) router.replace("/");
  }, [isAuthenticated, router]);
  async function login(event) {
    event.preventDefault();
    setError("");
    try {
      const result = await signIn({
        username: email.trim().toLowerCase(),
        password,
      });
      if (result.status === "error")
        setError(
          result.userError.error === "RATE_LIMITED"
            ? "Demasiados intentos. Espera unos minutos antes de volver a intentar."
            : "No pudimos iniciar sesión. Comprueba tu correo y contraseña.",
        );
      else setPassword("");
    } catch {
      setError("No pudimos iniciar sesión. Inténtalo de nuevo.");
    }
  }
  return (
    <main className="cloud-shell cloud-auth">
      <section className="cloud-auth-story">
        <div className="cloud-brand-mark" aria-hidden="true">
          <ChartNoAxesCombined className="size-7" />
        </div>
        <span className="cloud-eyebrow">SABROSITAS / ANÁLISIS DE VENTAS</span>
        <h1>
          Los números de tu negocio.
          <br />
          Una vista clara.
        </h1>
        <p>
          Reúne tus reportes, descubre qué se vende más y cuánto queda de cada
          venta después del costo de los productos.
        </p>
        <div className="cloud-auth-points">
          <Badge variant="secondary">
            <Files aria-hidden="true" />
            Reportes conectados
          </Badge>
          <Badge variant="secondary">
            <History aria-hidden="true" />
            Historial de reportes
          </Badge>
          <Badge variant="secondary">
            <ShieldCheck aria-hidden="true" />
            Acceso privado
          </Badge>
        </div>
      </section>
      <Card className="cloud-card cloud-auth-form">
        <LockKeyhole className="size-6" aria-hidden="true" />
        <span className="cloud-eyebrow">TU ESPACIO DE TRABAJO</span>
        <h2>Inicia sesión</h2>
        <p>Usa el correo y la contraseña de tu cuenta de Sabrositas.</p>
        <form onSubmit={login}>
          <Label htmlFor="signin-email">
            Correo electrónico
            <Input
              id="signin-email"
              name="username"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              disabled={pending}
            />
          </Label>
          <Label htmlFor="signin-password">
            Contraseña
            <Input
              id="signin-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              disabled={pending}
            />
          </Label>
          <Button
            variant="default"
            className="cloud-primary cloud-login"
            disabled={pending || !settings?.passwordAuthReady}
          >
            {pending ? (
              <LoaderCircle
                className="animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : null}
            {pending ? "Iniciando sesión…" : "Iniciar sesión"}
            {!pending && <ArrowRight aria-hidden="true" />}
          </Button>
        </form>
        {settings === undefined && (
          <p role="status">Comprobando disponibilidad…</p>
        )}
        {settings && !settings.passwordAuthReady && (
          <Alert className="cloud-warning" role="status">
            <TriangleAlert aria-hidden="true" />
            <AlertDescription>
              El acceso está pendiente de configuración por el administrador.
            </AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive" className="cloud-error">
            <TriangleAlert aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <p className="cloud-fine">
          Si necesitas una cuenta o recuperar el acceso, contacta al
          administrador del negocio.
        </p>
      </Card>
    </main>
  );
}
