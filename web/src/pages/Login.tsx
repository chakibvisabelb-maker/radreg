import { useState } from "react";
import { Logo } from "../components/Logo";
import { Button, ErrorBox, Field, Input } from "../components/ui";
import { LanguageToggle } from "../i18n";
import { useSession } from "../session";

export function LoginPage() {
  const { signIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-brand-900 to-brand-700 p-6">
      <div className="w-full max-w-sm rounded-xl bg-white p-7 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <Logo size={40} />
          <div className="flex-1">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">RadReg</h1>
            <p className="text-xs text-slate-500">National register of radiation sources and devices</p>
          </div>
          <LanguageToggle className="self-start text-brand-700" />
        </div>
        <p className="-mt-2 mb-6 border-s-2 border-brand-600 ps-3 text-sm italic text-slate-600">
          Protecting people, the public, workers and the environment from radiation hazards.
        </p>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await signIn(email, password);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Email">
            <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <ErrorBox message={error} />
          <Button type="submit" variant="primary" disabled={busy} className="w-full justify-center py-2">
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
        <p className="mt-5 text-xs text-slate-400">Accounts are created by an administrator. There is no self-registration.</p>
      </div>
    </div>
  );
}
