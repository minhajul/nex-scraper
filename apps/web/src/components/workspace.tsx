"use client";
import type { Capabilities } from "@nex/shared";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { CapabilitiesProvider } from "./capabilities";
import { Alert } from "./feedback";
import { Brand, Icon } from "./icon";
import { btn, iconTile } from "./ui";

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
  const answersEnabled = capabilities.search.model !== null;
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
  const onDashboard = pathname === "/dashboard";
  const nav = [
    { href: "/dashboard", icon: "grid", label: "Dashboard", selected: onDashboard },
    { href: "/scrapes", icon: "files", label: "Scrapes", selected: pathname.startsWith("/scrapes") },
    ...(searchEnabled
      ? ([
          {
            href: "/ask",
            icon: answersEnabled ? "sparkles" : "search",
            label: answersEnabled ? "Ask AI" : "Search",
            selected: pathname === "/ask",
          },
        ] as const)
      : []),
  ] as const;
  const section = onDashboard
    ? "Dashboard"
    : pathname === "/ask"
      ? answersEnabled
        ? "Ask AI"
        : "Search"
      : pathname === "/scrapes"
        ? "All scrapes"
        : "Details";
  return (
    <div className="min-h-screen md:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-brand-700 focus:shadow-lifted focus:ring-2 focus:ring-brand-400"
      >
        Skip to content
      </a>
      <aside className="z-20 flex shrink-0 flex-col border-slate-200/70 max-md:sticky max-md:bg-white/90 max-md:backdrop-blur-sm md:bg-white max-md:top-0 max-md:flex-row max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-2 max-md:border-b max-md:px-4 max-md:py-3 md:fixed md:inset-y-0 md:left-0 md:w-64 md:border-r md:px-4 md:py-5">
        <Link href="/" className="rounded-lg md:px-2">
          <Brand />
        </Link>
        <p className="mt-8 mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase max-md:hidden">
          Workspace
        </p>
        <nav aria-label="Primary" className="flex flex-col gap-1 max-md:order-last max-md:basis-full max-md:flex-row">
          {nav.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              // "page" on the page itself; "true" on a section you are inside, such as a scrape under Scrapes.
              aria-current={pathname === item.href ? "page" : item.selected ? "true" : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors max-md:gap-1.5 max-md:px-2.5 max-md:py-1.5 max-md:text-[13px] ${
                item.selected
                  ? "bg-brand-50 text-brand-700 ring-1 ring-brand-100 [&>svg]:text-brand-600"
                  : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 [&>svg]:text-slate-400 hover:[&>svg]:text-slate-600"
              }`}
            >
              <Icon name={item.icon} size={18} />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto mb-4 rounded-2xl bg-linear-to-br from-brand-50 via-white to-sky-50 p-4 ring-1 ring-brand-100 max-md:hidden">
          <span className={iconTile("sm", "white")}>
            <Icon name="sparkles" size={16} />
          </span>
          <strong className="mt-3 block text-[13px] font-semibold text-slate-900">
            {answersEnabled ? "Ask your scrapes" : "AI answers are off"}
          </strong>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            {answersEnabled
              ? "Finished scrapes are searchable right away, so you can ask questions and get answers with sources."
              : "Add an Anthropic API key to ask questions about your scrapes."}
          </p>
        </div>
        <div className="flex min-w-0 items-center gap-3 rounded-xl md:border-t md:border-slate-200/70 md:px-1 md:pt-4 max-md:ml-auto">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-linear-to-br from-brand-200 to-sky-100 text-sm font-semibold text-brand-800 max-md:size-8">
            {email.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1 max-md:hidden">
            <strong className="block truncate text-[13px] font-medium text-slate-900">Personal workspace</strong>
            <span className="block truncate text-xs text-slate-500" title={email}>
              {email}
            </span>
          </div>
          <button
            type="button"
            className={btn("ghost", "icon")}
            aria-label="Sign out"
            title="Sign out"
            onClick={logout}
            disabled={busy}
          >
            <Icon name="logout" size={17} />
          </button>
        </div>
        {error && <Alert className="mt-3 max-md:basis-full">{error}</Alert>}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col md:ml-64">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-4 border-b border-slate-200/70 bg-canvas/90 px-8 backdrop-blur-sm max-lg:px-6 max-md:hidden">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
            <span className="text-slate-400">Workspace</span>
            <Icon name="chevron" size={14} className="text-slate-300" />
            <span className="font-medium text-slate-800">{section}</span>
          </nav>
          <div className="flex items-center gap-3">
            <span
              className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200/80"
              title={
                answersEnabled
                  ? "Storage connected and AI answers are on"
                  : "Storage connected; AI answers are not configured"
              }
            >
              <span className="size-2 rounded-full bg-emerald-500 ring-3 ring-emerald-100" />
              Storage connected
              {answersEnabled && <span className="text-slate-400">· AI answers on</span>}
            </span>
            {!onDashboard && (
              <Link className={btn("primary", "sm")} href="/dashboard">
                <Icon name="plus" size={15} /> New scrape
              </Link>
            )}
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full flex-1 px-8 py-8 outline-none max-lg:px-6 max-md:px-4 max-md:py-6"
        >
          <CapabilitiesProvider value={capabilities}>{children}</CapabilitiesProvider>
        </main>
        <footer className="mx-auto flex w-full justify-between px-8 py-6 text-xs text-slate-400 max-lg:px-6 max-md:px-4">
          <span>Nex Scraper</span>
          <span>Keep the collection simple.</span>
        </footer>
      </div>
    </div>
  );
}
