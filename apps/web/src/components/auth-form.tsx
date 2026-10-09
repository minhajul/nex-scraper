"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { Brand, Icon } from "./icon";
import { alert, btn, field, fieldLabel, loader, pill } from "./ui";

export function AuthForm({ register = false }: { register?: boolean }) {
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
      router.replace("/dashboard");
      router.refresh();
    } catch (error) {
      setError((error as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-screen grid-cols-2 bg-white max-lg:grid-cols-1">
      <div className="relative m-3 flex flex-col justify-between gap-16 overflow-hidden rounded-3xl bg-linear-to-br from-brand-100 via-brand-50 to-sky-100 p-12 max-lg:hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full bg-white/50 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/3 -left-20 size-72 rounded-full bg-brand-200/50 blur-3xl"
        />
        <Link href="/" className="relative self-start">
          <Brand />
        </Link>
        <div className="relative">
          <span className={pill}>
            <Icon name="sparkles" size={13} /> Your content, collected
          </span>
          <h1 className="mt-5 max-w-[460px] text-[40px] leading-[1.15] font-bold tracking-tight">
            A little less browsing.{" "}
            <span className="text-brand-600">A lot more building.</span>
          </h1>
          <p className="mt-4 max-w-[400px] text-[15px] leading-relaxed text-slate-600">
            Bring the pages you need into one workspace. Clean Markdown, clear
            progress, and a history that stays yours.
          </p>
          <ul className="mt-8 flex flex-col gap-3">
            {[
              ["files", "Single pages & website crawls"],
              ["check", "Read, copy & download"],
              ["sparkles", "Ask questions with cited answers"],
            ].map(([icon, text]) => (
              <li key={text} className="flex items-center gap-3 text-sm text-slate-700">
                <span className="grid size-8 place-items-center rounded-lg bg-white/80 text-brand-600 shadow-soft">
                  <Icon name={icon as "files"} size={16} />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <span className="relative text-xs text-slate-500">
          Nex Scraper · A simpler scraping workflow
        </span>
      </div>
      <div className="relative flex items-center justify-center px-10 py-24 max-md:px-6">
        <Link
          className="absolute top-8 left-10 inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 transition-colors hover:text-slate-900 max-md:left-6"
          href="/"
        >
          <Icon name="back" size={15} /> Home
        </Link>
        <div className="w-full max-w-[380px] animate-fade-up">
          <Brand className="mb-10 lg:hidden" />
          <h2 className="text-[28px] font-bold tracking-tight">
            {register ? "Create your account" : "Welcome back"}
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            {register
              ? "A workspace for the web content you need."
              : "Sign in to pick up where you left off."}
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
                placeholder={
                  register ? "At least 10 characters" : "Your password"
                }
                required
              />
              {register && (
                <span className="mt-1.5 block text-xs text-slate-500">
                  Use at least 10 characters.
                </span>
              )}
            </div>
            {error && (
              <p className={alert("error")} role="alert">
                <Icon name="alert" size={16} className="mt-0.5" /> {error}
              </p>
            )}
            <button className={`${btn("primary", "lg")} mt-1 w-full`} disabled={busy}>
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
            <Link
              className="font-medium text-brand-600 hover:text-brand-800"
              href={register ? "/login" : "/register"}
            >
              {register ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
