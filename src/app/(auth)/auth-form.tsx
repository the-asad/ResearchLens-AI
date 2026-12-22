"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";
import { login, signup, type AuthState } from "./actions";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(mode === "login" ? login : signup, {});
  const params = useSearchParams();
  const next = params.get("next") ?? "";
  const urlError = params.get("error");
  const errors = state.fieldErrors;
  const error = state.error ?? (urlError && !state.notice ? "That link is invalid or has expired. Sign in below, or create your account again to get a new link." : null);

  return (
    <div className="auth-form-grid">
      <div>
      <h1>{mode === "login" ? "Sign in to your workspace" : "Create your research workspace"}</h1>
      <p className="auth-lede">
        {mode === "login" ? "Your papers, evidence and projects are where you left them." : "A private place to question your papers and check claims."}
      </p>

      </div>
      <div>
      {/* Both regions stay mounted so a new message is announced. */}
      <div role="alert">
        {error && !pending && <p className="auth-msg bad"><AlertCircle aria-hidden />{error}</p>}
      </div>
      <div role="status">
        {state.notice && !pending && <p className="auth-msg good"><MailCheck aria-hidden />{state.notice}</p>}
        {pending && <span className="sr-only">{mode === "login" ? "Signing in" : "Creating your account"}</span>}
      </div>

      <form action={action} className="auth-fields space-y-5" noValidate aria-busy={pending}>
        {mode === "login" && <input type="hidden" name="next" value={next} />}
        {mode === "signup" && (
          <div>
            <Label htmlFor="displayName">Name</Label>
            <Input id="displayName" name="displayName" autoComplete="name" defaultValue={state.values?.displayName} aria-invalid={!!errors?.displayName} aria-describedby={errors?.displayName ? "displayName-error" : undefined} maxLength={120} required />
            <FieldError id="displayName-error" messages={errors?.displayName} />
          </div>
        )}
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} aria-invalid={!!errors?.email} aria-describedby={errors?.email ? "email-error" : undefined} maxLength={254} required />
          <FieldError id="email-error" messages={errors?.email} />
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} aria-invalid={!!errors?.password} aria-describedby={errors?.password ? "password-error" : mode === "signup" ? "password-hint" : undefined} maxLength={128} required />
          {mode === "signup" && !errors?.password && <p id="password-hint" className="mt-1.5 text-sm text-muted">At least 8 characters, including a letter and a number.</p>}
          <FieldError id="password-error" messages={errors?.password} />
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {mode === "login" ? (pending ? "Signing in…" : "Sign in") : pending ? "Creating account…" : "Create account"}
        </Button>
      </form>

      <p className="auth-swap">
        {mode === "login" ? "New to ResearchLens? " : "Already have an account? "}
        <Link href={mode === "login" ? "/signup" : "/login"}>{mode === "login" ? "Create an account" : "Sign in"}</Link>
      </p>
      </div>
    </div>
  );
}
