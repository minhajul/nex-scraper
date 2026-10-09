"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { api, Capabilities } from "@/lib/client";
import { CapabilitiesProvider } from "./capabilities";
import { alert, btn } from "./ui";
import { Brand, Icon } from "./icon";

export function Workspace({
  email,
  capabilities,
  children,
}: {
  email: string;
  capabilities: Capabilities;
  children: React.ReactNode;
}) {
  const searchEnabled = capabilities.search.enabled;
  const pathname = usePathname();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    setError("");
    try {
      await api("auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } catch (error) {
      setError((error as Error).message);
      setBusy(false);
    }
  }
  const section =
    pathname === "/dashboard"
      ? "Dashboard"
      : pathname === "/scrapes"
        ? "All scrapes"
        : "Scrape details";
  const navLink = (selected: boolean) =>
    `group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors max-md:gap-1.5 max-md:px-2.5 max-md:py-1.5 max-md:text-[13px] ${
      selected
        ? "bg-brand-50 text-brand-700 ring-1 ring-brand-100"
        : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
    }`;
  const navIcon = (selected: boolean) =>
    selected ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600";
  const onDashboard = pathname === "/dashboard";
  const onScrapes = pathname.startsWith("/scrapes");
  return (
    <div className="min-h-screen md:flex">
      <aside className="z-20 flex shrink-0 flex-col border-slate-200/70 bg-white/70 backdrop-blur-xl max-md:sticky max-md:top-0 max-md:flex-row max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-2 max-md:border-b max-md:px-4 max-md:py-3 md:fixed md:inset-y-0 md:left-0 md:w-64 md:border-r md:px-4 md:py-5">
        <Link href="/" className="rounded-lg md:px-2">
          <Brand />
        </Link>
        <p className="mt-8 mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase max-md:hidden">
          Workspace
        </p>
        <nav className="flex flex-col gap-1 max-md:order-last max-md:basis-full max-md:flex-row">
          <Link className={navLink(onDashboard)} href="/dashboard">
            <Icon name="grid" size={18} className={navIcon(onDashboard)} />
            Dashboard
          </Link>
          <Link className={navLink(onScrapes)} href="/scrapes">
            <Icon name="files" size={18} className={navIcon(onScrapes)} />
            Scrapes
          </Link>
          {searchEnabled && (
            <Link className={navLink(false)} href="/dashboard#search">
              <Icon name="sparkles" size={18} className={navIcon(false)} />
              Ask AI
            </Link>
          )}
        </nav>
        <div className="mt-auto mb-4 rounded-2xl bg-linear-to-br from-brand-50 via-white to-sky-50 p-4 ring-1 ring-brand-100 max-md:hidden">
          <span className="grid size-8 place-items-center rounded-lg bg-white text-brand-600 shadow-soft ring-1 ring-brand-100">
            <Icon name="sparkles" size={16} />
          </span>
          <strong className="mt-3 block text-[13px] font-semibold text-slate-900">
            {searchEnabled ? "Ask your scrapes" : "AI search is off"}
          </strong>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            {searchEnabled
              ? "Finished scrapes are indexed automatically, so you can ask questions and get answers with sources."
              : "Connect an AI search provider to ask questions about your scrapes."}
          </p>
        </div>
        <div className="flex min-w-0 items-center gap-3 rounded-xl md:border-t md:border-slate-200/70 md:px-1 md:pt-4 max-md:ml-auto">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-linear-to-br from-brand-200 to-sky-100 text-sm font-semibold text-brand-800 max-md:size-8">
            {email.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1 max-md:hidden">
            <strong className="block truncate text-[13px] font-medium text-slate-900">
              Personal workspace
            </strong>
            <span
              className="block truncate text-xs text-slate-500"
              title={email}
            >
              {email}
            </span>
          </div>
          <button
            className={`${btn("ghost", "sm")} size-8 px-0`}
            aria-label="Sign out"
            title="Sign out"
            onClick={logout}
            disabled={busy}
          >
            <Icon name="logout" size={17} />
          </button>
        </div>
        {error && (
          <p className={`${alert("error")} mt-3 max-md:basis-full`} role="alert">
            {error}
          </p>
        )}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col md:ml-64">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-4 border-b border-slate-200/70 bg-canvas/80 px-8 backdrop-blur-xl max-lg:px-6 max-md:hidden">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
            <span className="text-slate-400">Workspace</span>
            <Icon name="chevron" size={14} className="text-slate-300" />
            <span className="font-medium text-slate-800">{section}</span>
          </nav>
          <div className="flex items-center gap-3">
            <span
              className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200/80"
              title={
                searchEnabled
                  ? "Storage connected and AI search is on"
                  : "Storage connected; AI search is not configured"
              }
            >
              <span className="relative flex size-2">
                <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
                <span className="relative size-2 rounded-full bg-emerald-500" />
              </span>
              Storage connected
              {searchEnabled && (
                <span className="text-slate-400">· AI search on</span>
              )}
            </span>
            {!onDashboard && (
              <Link className={btn("primary", "sm")} href="/dashboard">
                <Icon name="plus" size={15} /> New scrape
              </Link>
            )}
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-8 py-8 max-lg:px-6 max-md:px-4 max-md:py-6">
          <CapabilitiesProvider value={capabilities}>
            {children}
          </CapabilitiesProvider>
        </main>
        <footer className="mx-auto flex w-full max-w-6xl justify-between px-8 py-6 text-xs text-slate-400 max-lg:px-6 max-md:px-4">
          <span>Nex Scraper</span>
          <span>Keep the collection simple.</span>
        </footer>
      </div>
    </div>
  );
}
