"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { api, Capabilities, modelLabel } from "@/lib/client";
import { CapabilitiesProvider } from "./capabilities";
import { notice, statusDot } from "./ui";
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
  const navLink = (selected: boolean) =>
    `flex items-center gap-3 rounded-8 px-3.25 py-3 text-13 font-medium hover:bg-sage-100 max-md:gap-1.5 max-md:p-2 max-md:text-11 ${
      selected ? "bg-sage-150 text-moss-700" : "text-sage-600"
    }`;
  return (
    <div className="flex min-h-screen max-md:block">
      <aside className="fixed inset-y-0 left-0 z-5 flex w-61 shrink-0 flex-col border-r border-slate-200 bg-white px-5.25 pt-7.75 pb-5 max-lg:w-53.75 max-md:static max-md:w-auto max-md:flex-row max-md:flex-wrap max-md:items-center max-md:gap-5 max-md:border-r-0 max-md:border-b max-md:px-5 max-md:py-4">
        <Link href="/">
          <Brand size="sidebar" />
        </Link>
        <span className="mx-3 mt-11.75 mb-3 text-9 tracking-[0.13em] text-sage-450 max-md:hidden">
          WORKSPACE
        </span>
        <nav className="flex flex-col gap-1.25 max-md:ml-auto max-md:flex-row max-md:gap-1">
          <Link className={navLink(pathname === "/dashboard")} href="/dashboard">
            <Icon name="grid" size={17} className="max-md:w-4" /> Dashboard
          </Link>
          <Link
            className={navLink(pathname.startsWith("/scrapes"))}
            href="/scrapes"
          >
            <Icon name="files" size={17} className="max-md:w-4" /> All scrapes
          </Link>
          {searchEnabled && (
            <Link className={navLink(false)} href="/dashboard#search">
              <Icon name="sparkles" size={17} className="max-md:w-4" /> Ask
              your scrapes
            </Link>
          )}
        </nav>
        <div className="mt-auto mb-6 rounded-10 border border-sage-200 bg-sage-100 px-4 py-4.5 text-moss-500 max-md:hidden">
          <Icon name="sparkles" size={16} />
          {searchEnabled ? (
            <>
              <strong className="mt-2.5 block text-12 text-sage-700">
                Ask your scrapes
              </strong>
              <p className="mt-1.25 text-11 leading-[1.8] text-sage-500">
                Finished scrapes are indexed by Cloudflare AI Search, so you
                can ask questions and get answers with sources.
              </p>
            </>
          ) : (
            <>
              <strong className="mt-2.5 block text-12 text-sage-700">
                AI search is off
              </strong>
              <p className="mt-1.25 text-11 leading-[1.8] text-sage-500">
                Connect Cloudflare AI Search to ask questions about your
                scrapes.
              </p>
            </>
          )}
        </div>
        <div className="flex items-center gap-2.25 border-t border-slate-200 pt-4.75 max-md:basis-full max-md:border-0 max-md:p-0">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sage-150 text-12 text-sage-700 max-md:size-6.25">
            {email.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <strong className="block text-10 font-semibold max-md:hidden">
              Personal workspace
            </strong>
            <span
              className="block overflow-hidden text-10 text-ellipsis whitespace-nowrap text-sage-500 max-md:text-11"
              title={email}
            >
              {email}
            </span>
          </div>
          <button
            className="p-0.75 text-sage-500 max-md:ml-auto"
            aria-label="Sign out"
            title="Sign out"
            onClick={logout}
            disabled={busy}
          >
            <Icon name="logout" size={18} />
          </button>
        </div>
        {error && (
          <p className={notice("error")} role="alert">
            {error}
          </p>
        )}
      </aside>
      <div className="ml-61 flex min-w-0 flex-1 flex-col max-lg:ml-53.75 max-md:ml-0">
        <header className="flex h-18.5 items-center justify-between border-b border-slate-200 bg-white/44 px-10.5 text-12 text-sage-600 max-lg:px-6.5 max-md:h-12.75 max-md:px-5.5 max-md:text-10">
          <span>
            Workspace{" "}
            <span className="ml-3.25 text-sage-400">
              /{" "}
              {pathname === "/dashboard"
                ? "Dashboard"
                : pathname === "/scrapes"
                  ? "All scrapes"
                  : "Scrape details"}
            </span>
          </span>
          <span
            className="flex items-center gap-1.75 text-10 max-md:hidden"
            title={
              searchEnabled
                ? `AI answers by ${modelLabel(capabilities)}`
                : "AI search is not configured"
            }
          >
            <span className={`${statusDot} text-emerald-600`} />
            Cloudflare R2
            {searchEnabled && " · AI search on"}
          </span>
        </header>
        <main className="mx-auto w-full max-w-[1150px] flex-1 px-10.5 pt-9.75 pb-10 max-lg:px-6.5 max-md:px-5 max-md:py-7 xl:pt-12">
          <CapabilitiesProvider value={capabilities}>
            {children}
          </CapabilitiesProvider>
        </main>
        <footer className="flex justify-between border-t border-sage-200 px-10.5 py-5 text-10 text-sage-450 max-lg:px-6.5 max-md:px-5 max-md:py-4.5">
          Nex Scraper <span>Keep the collection simple.</span>
        </footer>
      </div>
    </div>
  );
}
