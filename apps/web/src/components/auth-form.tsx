"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { loginUrl } from "@/lib/next-path";
import { Alert, Glow } from "./feedback";
import { Brand, Icon } from "./icon";
import { backLink, btn, field, fieldLabel, iconTile, link, loader, pill } from "./ui";

const FEATURES = [
  ["files", "Single pages & website crawls"],
  ["check", "Read, copy & download"],
  ["sparkles", "Ask questions with cited answers"],
] as const;

/**
 * The sign-in or create-account page. `next` is the path to open after signing in, already checked
 * with safeNextPath (the dashboard without one). `closed`: new accounts can't be created, so the
 * create-account page says so instead of showing a form that can only fail.
 */
export function AuthForm({
  register = false,
  closed = false,
  next,
}: {
  register?: boolean;
  closed?: boolean;
  next?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      await api(`auth/${register ? "register" : "login"}`, {
        method: "POST",
        body: JSON.stringify({
          email: form.get("email"),
          password: form.get("password"),
        }),
      });
      router.replace(next ?? "/dashboard");
      router.refresh();
    } catch (error) {
      setError((error as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-screen grid-cols-2 bg-white max-lg:grid-cols-1">
      <div className="relative m-3 flex flex-col justify-between gap-16 overflow-hidden rounded-3xl bg-linear-to-br from-brand-100 via-brand-50 to-sky-100 p-12 max-lg:hidden">
        <Glow color="white" className="-right-40 -bottom-40 size-[36rem] opacity-70" />
        <Glow color="brand-200" className="top-1/4 -left-32 size-[28rem] opacity-70" />
        <Link href="/" className="relative self-start">
          <Brand />
        </Link>
        <div className="relative">
          <span className={pill}>
            <Icon name="sparkles" size={13} /> Your content, collected
          </span>
          <h1 className="mt-5 max-w-[460px] text-[40px] leading-[1.15] font-bold tracking-tight">
            A little less browsing. <span className="text-brand-600">A lot more building.</span>
          </h1>
          <p className="mt-4 max-w-[400px] text-[15px] leading-relaxed text-slate-600">
            Bring the pages you need into one workspace. Clean Markdown, clear progress, and a history that stays yours.
          </p>
          <ul className="mt-8 flex flex-col gap-3">
            {FEATURES.map(([icon, text]) => (
              <li key={text} className="flex items-center gap-3 text-sm text-slate-700">
                <span className={iconTile("sm", "white")}>
                  <Icon name={icon} size={16} />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <span className="relative text-xs text-slate-500">Nex Scraper · A simpler scraping workflow</span>
      </div>
      <div className="relative flex items-center justify-center px-10 py-24 max-md:px-6">
        <Link className={`${backLink} absolute top-8 left-10 max-md:left-6`} href="/">
          <Icon name="back" size={15} /> Home
        </Link>
        <div className="w-full max-w-[380px] animate-fade-up">
          <Brand className="mb-10 lg:hidden" />
          {register && closed ? (
            <RegistrationClosed next={next} />
          ) : (
            <>
              <h2 className="text-[28px] font-bold tracking-tight">
                {register ? "Create your account" : "Welcome back"}
              </h2>
              <p className="mt-2 text-sm text-slate-500">
                {register ? "A workspace for the web content you need." : "Sign in to pick up where you left off."}
              </p>
              <form onSubmit={submit} className="mt-8 flex flex-col gap-5">
                <div>
                  <label className={fieldLabel} htmlFor="email">
                    Email address
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    className={field}
                    placeholder="you@example.com"
                    autoComplete="email"
                    maxLength={254}
                    required
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "auth-error" : undefined}
                  />
                </div>
                <div>
                  <label className={fieldLabel} htmlFor="password">
                    Password
                  </label>
                  <input
                    id="password"
                    name="password"
                    type="password"
                    className={field}
                    autoComplete={register ? "new-password" : "current-password"}
                    minLength={10}
                    maxLength={128}
                    placeholder={register ? "At least 10 characters" : "Your password"}
                    required
                    aria-invalid={error ? true : undefined}
                    aria-describedby={
                      [register && "password-hint", error && "auth-error"].filter(Boolean).join(" ") || undefined
                    }
                  />
                  {register && (
                    <span id="password-hint" className="mt-1.5 block text-xs text-slate-500">
                      Use at least 10 characters.
                    </span>
                  )}
                </div>
                {error && <Alert id="auth-error">{error}</Alert>}
                <button type="submit" className={`${btn("primary", "lg")} mt-1 w-full`} disabled={busy}>
                  {busy ? (
                    <>
                      <span className={loader} /> Please wait…
                    </>
                  ) : (
                    <>
                      {register ? "Create account" : "Sign in"}
                      <Icon name="arrow" size={17} />
                    </>
                  )}
                </button>
              </form>
              <p className="mt-8 text-center text-sm text-slate-500">
                {register ? "Already have an account?" : "New to Nex Scraper?"}{" "}
                <Link className={link} href={loginUrl(next, register ? "/login" : "/register")}>
                  {register ? "Sign in" : "Create an account"}
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

/** The create-account page while registration is closed (ALLOW_REGISTRATION=false on the API). */
function RegistrationClosed({ next }: { next?: string }) {
  return (
    <>
      <h2 className="text-[28px] font-bold tracking-tight">Registration is closed</h2>
      <p className="mt-2 text-sm text-slate-500">New accounts can’t be created right now. Already have one?</p>
      <Link className={`${btn("primary", "lg")} mt-8 w-full`} href={loginUrl(next)}>
        Sign in
        <Icon name="arrow" size={17} />
      </Link>
    </>
  );
}
