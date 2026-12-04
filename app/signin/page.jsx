import { Card } from "@/components/ui/card";
import SignIn from "../../components/SignIn.jsx";

export default function SignInPage() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL)
    return (
      <main className="cloud-shell cloud-auth">
        <Card className="cloud-card">
          <h1>Sabrositas</h1>
          <p>El espacio de trabajo está pendiente de configuración.</p>
        </Card>
      </main>
    );
  return <SignIn />;
}
