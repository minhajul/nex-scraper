"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { api, Capabilities, modelLabel, storageLabel } from "@/lib/client";
import { CapabilitiesProvider } from "./capabilities";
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
  return (
    <div className="workspace">
      <aside className="sidebar">
        <Link href="/">
          <Brand />
        </Link>
        <span className="sidebar-label">WORKSPACE</span>
        <nav>
          <Link
            className={pathname === "/dashboard" ? "selected" : ""}
            href="/dashboard"
          >
            <Icon name="grid" size={17} /> Dashboard
          </Link>
          <Link
            className={pathname.startsWith("/scrapes") ? "selected" : ""}
            href="/scrapes"
          >
            <Icon name="files" size={17} /> All scrapes
          </Link>
          {searchEnabled && (
            <Link href="/dashboard#search">
              <Icon name="sparkles" size={17} /> Ask your scrapes
            </Link>
          )}
        </nav>
        <div className="sidebar-tip">
          <Icon name="sparkles" size={16} />
          {searchEnabled ? (
            <>
              <strong>Ask your scrapes</strong>
              <p>
                Finished scrapes are indexed by Cloudflare AI Search, so you
                can ask questions and get answers with sources.
              </p>
            </>
          ) : (
            <>
              <strong>AI search is off</strong>
              <p>
                Connect Cloudflare AI Search to ask questions about your
                scrapes.
              </p>
            </>
          )}
        </div>
        <div className="account">
          <span className="avatar">{email.slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>Personal workspace</strong>
            <span title={email}>{email}</span>
          </div>
          <button
            aria-label="Sign out"
            title="Sign out"
            onClick={logout}
            disabled={busy}
          >
            <Icon name="logout" size={18} />
          </button>
        </div>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
      </aside>
      <div className="workspace-main">
        <header className="workspace-top">
          <span>
            Workspace{" "}
            <span className="crumb">
              /{" "}
              {pathname === "/dashboard"
                ? "Dashboard"
                : pathname === "/scrapes"
                  ? "All scrapes"
                  : "Scrape details"}
            </span>
          </span>
          <span
            className="workspace-status"
            title={
              searchEnabled
                ? `AI answers by ${modelLabel(capabilities)}`
                : "AI search is not configured"
            }
          >
            <span className="status-dot" />
            {storageLabel(capabilities)}
            {searchEnabled && " · AI search on"}
          </span>
        </header>
        <main className="workspace-content">
          <CapabilitiesProvider value={capabilities}>
            {children}
          </CapabilitiesProvider>
        </main>
        <footer className="workspace-footer">
          Nex Scraper <span>Keep the collection simple.</span>
        </footer>
      </div>
    </div>
  );
}
