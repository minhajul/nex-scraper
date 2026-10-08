"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { Brand, Icon } from "./icon";
import { button, eyebrow, notice } from "./ui";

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
    <main className="grid min-h-screen grid-cols-2 bg-white max-md:grid-cols-1">
      <div className="flex flex-col justify-between gap-20 bg-sage-200 bg-[radial-gradient(ellipse_at_bottom_left,var(--color-sage-350),transparent_70%)] px-15 py-11.25 max-lg:p-10 max-md:hidden">
        <Link href="/">
          <Brand />
        </Link>
        <div>
          <span className={eyebrow}>YOUR CONTENT, COLLECTED.</span>
          <h1 className="my-5.5 text-40 leading-[1.3] max-lg:text-34">
            A little less browsing.
            <br />
            <span className="text-sage-700">A lot more building.</span>
          </h1>
          <p className="mb-7.5 max-w-[370px] leading-[1.9]">
            Bring the pages you need into one workspace. Clean Markdown, clear
            progress, and a history that stays yours.
          </p>
          <div className="mt-4.25 flex items-center gap-3 text-sage-800">
            <Icon name="files" />
            <span>Single pages & website crawls</span>
          </div>
          <div className="mt-4.25 flex items-center gap-3 text-sage-800">
            <Icon name="check" />
            <span>Read, copy & download</span>
          </div>
        </div>
        <span className="text-11 text-sage-500">
          Nex Scraper · A simpler scraping workflow
        </span>
      </div>
      <div className="relative flex items-center justify-center px-10 py-25 max-md:min-h-screen max-md:px-7.5 max-md:pt-25 max-md:pb-12.5">
        <Link
          className="absolute top-11.5 left-11 text-12 text-sage-500 max-md:top-7.5 max-md:left-7.5"
          href="/"
        >
          ← Back to home
        </Link>
        <div className="w-full max-w-[360px]">
          <span className={eyebrow}>LET’S GET YOU SETTLED IN</span>
          <h2 className="mt-3.5 mb-2.5 text-31">
            {register ? "Create your account" : "Welcome back"}
          </h2>
          <p className="text-13">
            {register
              ? "A workspace for the web content you need."
              : "Sign in to pick up where you left off."}
          </p>
          <form onSubmit={submit} className="mt-8">
            <label className="mt-5 mb-2 block" htmlFor="email">
              Email address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              maxLength={254}
              required
            />
            <label className="mt-5 mb-2 block" htmlFor="password">
              Password
            </label>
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
              <span className="mt-1.5 block text-11 text-sage-500">
                Use at least 10 characters.
              </span>
            )}
            {error && (
              <p className={notice("error")} role="alert">
                {error}
              </p>
            )}
            <button className={`${button("dark")} mt-6.25 w-full`} disabled={busy}>
              {busy ? "Please wait…" : register ? "Create account" : "Sign in"}{" "}
              {!busy && <Icon name="arrow" size={18} />}
            </button>
          </form>
          <p className="mt-6.25 text-center text-13">
            {register ? "Already have an account?" : "New to Nex Scraper?"}{" "}
            <Link
              className="ml-1.25 font-semibold text-emerald-600"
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
