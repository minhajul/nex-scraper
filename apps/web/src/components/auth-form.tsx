"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { Brand, Icon } from "./icon";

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
    <main className="auth-page">
      <div className="auth-aside">
        <Link href="/">
          <Brand />
        </Link>
        <div>
          <span className="eyebrow">YOUR CONTENT, COLLECTED.</span>
          <h1>
            A little less browsing.
            <br />
            <span>A lot more building.</span>
          </h1>
          <p>
            Bring the pages you need into one workspace. Clean Markdown, clear
            progress, and a history that stays yours.
          </p>
          <div className="auth-benefit">
            <Icon name="files" />
            <span>Single pages & website crawls</span>
          </div>
          <div className="auth-benefit">
            <Icon name="check" />
            <span>Read, copy & download</span>
          </div>
        </div>
        <span className="auth-bottom">
          Nex Scraper · A simpler scraping workflow
        </span>
      </div>
      <div className="auth-main">
        <Link className="auth-back" href="/">
          ← Back to home
        </Link>
        <div className="auth-card">
          <span className="eyebrow">LET’S GET YOU SETTLED IN</span>
          <h2>{register ? "Create your account" : "Welcome back"}</h2>
          <p>
            {register
              ? "A workspace for the web content you need."
              : "Sign in to pick up where you left off."}
          </p>
          <form onSubmit={submit}>
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              name="email"
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              maxLength={254}
              required
            />
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete={register ? "new-password" : "current-password"}
              minLength={10}
              maxLength={128}
              placeholder={
                register ? "At least 10 characters" : "Your password"
              }
              required
            />
            {register && (
              <span className="input-hint">Use at least 10 characters.</span>
            )}
            {error && (
              <p className="notice error" role="alert">
                {error}
              </p>
            )}
            <button className="button dark full" disabled={busy}>
              {busy ? "Please wait…" : register ? "Create account" : "Sign in"}{" "}
              {!busy && <Icon name="arrow" size={18} />}
            </button>
          </form>
          <p className="auth-switch">
            {register ? "Already have an account?" : "New to Nex Scraper?"}{" "}
            <Link href={register ? "/login" : "/register"}>
              {register ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
