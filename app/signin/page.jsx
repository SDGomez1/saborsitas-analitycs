import { Card } from "@/components/ui/card";
import SignIn from "../../components/SignIn.jsx";

export default function SignInPage() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL)
    return (
      <main className="cloud-shell cloud-auth">
        <Card className="cloud-card">
          <h1>Sabrositas</h1>
          <p>
            El acceso aún no está listo. Contacta al administrador del negocio
            para que lo habilite.
          </p>
        </Card>
      </main>
    );
  return <SignIn />;
}
