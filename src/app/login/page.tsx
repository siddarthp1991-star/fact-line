import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Factline" };

export default function LoginPage() {
  return (
    <div className="bg-grid flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2 text-sm font-semibold tracking-tight">
          <span className="grid size-6 place-items-center rounded-md bg-brand text-[11px] font-bold text-white">F</span>
          Factline
        </div>
        <div className="rounded-lg border border-border bg-card p-6">
          <h1 className="text-base font-medium">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Evidence-backed brand facts: what your website says, where it says it, and where it disagrees.
          </p>
          <LoginForm />
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">Prototype · Built by Siddarth Prabakaran</p>
      </div>
    </div>
  );
}
