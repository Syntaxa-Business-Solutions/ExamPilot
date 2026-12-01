"use client";

import { FormEvent, useState } from "react";
import { ArrowRight, GraduationCap } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import type { Database } from "@/lib/supabase/database.types";

export function SupabaseSetupRequired() {
  return (
    <main className="connection-screen">
      <section className="connection-card">
        <Brand />
        <span className="eyebrow">SETUP REQUIRED</span>
        <h1>Connect your Supabase project</h1>
        <p>Add the project URL and publishable key to <code>.env.local</code>, apply the SQL migrations, then restart the app.</p>
        <pre>NEXT_PUBLIC_SUPABASE_URL{"\n"}NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</pre>
        <p className="connection-footnote">These public client values are protected by database Row Level Security. Never add a service-role key to this app.</p>
      </section>
    </main>
  );
}

export function AuthPanel({
  client,
  notice,
  externalError,
  onNotice,
}: {
  client: SupabaseClient<Database>;
  notice: string | null;
  externalError: string | null;
  onNotice: (message: string | null) => void;
}) {
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    onNotice(null);
    try {
      if (mode === "signUp") {
        const { data, error: signUpError } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: name.trim() } },
        });
        if (signUpError) throw signUpError;
        if (!data.session) onNotice("Check your email to confirm your account, then sign in.");
      } else {
        const { error: signInError } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
      }
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Authentication failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function changeMode(nextMode: "signIn" | "signUp") {
    setMode(nextMode);
    setError(null);
    onNotice(null);
  }

  return (
    <main className="connection-screen">
      <section className="connection-card">
        <Brand />
        <span className="eyebrow">{mode === "signIn" ? "YOUR STUDY SPACE" : "GET STARTED"}</span>
        <h1>{mode === "signIn" ? "Welcome back" : "Create your account"}</h1>
        <p>{mode === "signIn" ? "Sign in to continue your study journey." : "Your study plans and progress are private to your account."}</p>
        <form className="connection-form" onSubmit={(event) => void submit(event)}>
          {mode === "signUp" && (
            <label>
              Your name
              <input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} />
            </label>
          )}
          <label>
            Email
            <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <label>
            Password
            <input type="password" autoComplete={mode === "signIn" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required />
          </label>
          {(error || externalError) && <p className="connection-error" role="alert">{error ?? externalError}</p>}
          {notice && <p className="connection-notice" role="status">{notice}</p>}
          <button className="button button-primary connection-submit" type="submit" disabled={busy}>
            {busy ? "Please wait…" : mode === "signIn" ? "Sign in" : "Create account"}
            {!busy && <ArrowRight size={16} />}
          </button>
        </form>
        <p className="connection-switch">
          {mode === "signIn" ? "New to ExamPilot?" : "Already have an account?"}
          <button onClick={() => changeMode(mode === "signIn" ? "signUp" : "signIn")}>
            {mode === "signIn" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </section>
    </main>
  );
}

function Brand() {
  return (
    <Link className="brand connection-brand" href="/" aria-label="ExamPilot home">
      <span className="brand-mark"><GraduationCap size={21} strokeWidth={2.2} /></span>
      <span><strong>exam<span>pilot</span></strong><small>Study with purpose</small></span>
    </Link>
  );
}
