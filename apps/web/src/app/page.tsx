import Link from "next/link";
import { Brand, Icon } from "@/components/icon";
import { btn, card, iconTile, link, pill, status } from "@/components/ui";

const STEPS = [
  {
    icon: "link",
    title: "Paste a URL",
    text: "Start with a single page, or crawl up to 25 pages on the same website.",
  },
  {
    icon: "clock",
    title: "Follow the progress",
    text: "Know what’s queued, running, ready, or needs another try.",
  },
  {
    icon: "files",
    title: "Make it yours",
    text: "Read, copy, and download your Markdown. Find it again in your history.",
  },
] as const;

export default function Home() {
  return (
    <div className="relative overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[760px]">
        <div className="absolute -top-40 left-1/2 size-[640px] -translate-x-1/2 rounded-full bg-brand-200/50 blur-3xl" />
        <div className="absolute top-20 -right-24 size-96 rounded-full bg-sky-100/80 blur-3xl" />
        <div className="absolute top-60 -left-24 size-80 rounded-full bg-pink-100/60 blur-3xl" />
      </div>

      <header className="sticky top-0 z-20 border-b border-transparent backdrop-blur-xl">
        <div className="mx-auto flex h-18 max-w-6xl items-center justify-between px-6">
          <Link href="/" aria-label="Nex Scraper home" className="rounded-lg">
            <Brand />
          </Link>
          <nav className="flex items-center gap-2 text-sm">
            <a className={`${btn("ghost", "sm")} max-sm:hidden`} href="#how-it-works">
              How it works
            </a>
            <Link className={btn("ghost", "sm")} href="/login">
              Sign in
            </Link>
            <Link className={btn("primary", "sm")} href="/register">
              Get started <Icon name="arrow" size={15} />
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl grid-cols-[1.05fr_1fr] items-center gap-16 px-6 pt-16 pb-24 max-lg:gap-10 max-md:grid-cols-1 max-md:pt-10 max-md:pb-16">
          <div className="animate-fade-up">
            <span className={pill}>
              <Icon name="sparkles" size={13} /> A simpler way to collect the web
            </span>
            <h1 className="mt-6 text-6xl leading-[1.05] font-extrabold tracking-tight max-lg:text-5xl max-md:text-[42px]">
              From a URL to{" "}
              <span className="bg-linear-to-r from-brand-600 via-brand-500 to-sky-500 bg-clip-text text-transparent">
                usable content.
              </span>
            </h1>
            <p className="mt-6 max-w-[460px] text-lg leading-relaxed text-slate-500 max-md:text-base">
              Turn web pages into clean Markdown. Scrape a page or explore a
              website, follow every job, and keep your content in one calm
              workspace.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link className={btn("primary", "lg")} href="/register">
                Start scraping <Icon name="arrow" size={17} />
              </Link>
              <a className={btn("secondary", "lg")} href="#how-it-works">
                See how it works
              </a>
            </div>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-slate-500">
              {["No API key to remember", "Your own scrape history"].map((item) => (
                <span key={item} className="flex items-center gap-2">
                  <span className="grid size-5 place-items-center rounded-full bg-emerald-50 text-emerald-600 ring-1 ring-emerald-600/15">
                    <Icon name="check" size={12} />
                  </span>
                  {item}
                </span>
              ))}
            </div>
          </div>

          <div className="relative max-md:mx-auto max-md:w-full max-md:max-w-[520px]">
            <div aria-hidden="true" className="absolute -inset-4 -z-10 rounded-[32px] bg-linear-to-br from-brand-100/80 to-sky-100/60 blur-xl" />
            <div className="overflow-hidden rounded-3xl border border-white/80 bg-white/90 shadow-lifted ring-1 ring-slate-200/60 backdrop-blur">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                <span className="flex gap-1.5" aria-hidden="true">
                  <span className="size-2.5 rounded-full bg-rose-200" />
                  <span className="size-2.5 rounded-full bg-amber-200" />
                  <span className="size-2.5 rounded-full bg-emerald-200" />
                </span>
                <span className="text-xs text-slate-400">Your next scrape</span>
                <span className={status("completed")}>
                  <span className="size-1.5 rounded-full bg-emerald-500" /> Ready
                </span>
              </div>
              <div className="p-6 max-sm:p-5">
                <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                  Source URL
                </span>
                <div className="mt-2 flex items-center gap-2.5 rounded-xl bg-slate-50 px-3.5 py-3 text-sm text-slate-700 ring-1 ring-slate-200/70">
                  <Icon name="globe" size={17} className="text-brand-500" />
                  https://example.com
                </div>
                <div className="my-6 flex items-center gap-3 text-xs text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <Icon name="link" size={15} className="text-slate-400" /> Fetch
                  </span>
                  <i className="h-px flex-1 bg-linear-to-r from-slate-200 to-brand-200" />
                  <span className="flex items-center gap-1.5">
                    <Icon name="files" size={15} className="text-brand-400" /> Extract
                  </span>
                  <i className="h-px flex-1 bg-linear-to-r from-brand-200 to-emerald-200" />
                  <span className="flex items-center gap-1.5 font-medium text-emerald-600">
                    <Icon name="check" size={15} /> Ready
                  </span>
                </div>
                <div className="rounded-xl bg-slate-50/80 px-5 py-5 font-mono text-[12.5px] leading-[1.9] text-slate-700 ring-1 ring-slate-200/60">
                  <div>
                    <span className="text-brand-500">#</span> Example Domain
                  </div>
                  <div className="mt-3 text-slate-500">
                    This domain is for use in illustrative examples in
                    documents.
                  </div>
                  <div className="mt-3 text-sky-600">
                    [Learn more](https://iana.org/domains)
                  </div>
                </div>
                <div className="mt-4 flex justify-between text-xs text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <span className="size-1.5 rounded-full bg-brand-400" /> Clean Markdown
                  </span>
                  <span>Ready for your next step</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-24 max-md:pb-16">
          <div className="mx-auto mb-12 max-w-[560px] text-center">
            <span className="text-[13px] font-semibold text-brand-600">
              A small workflow. A useful result.
            </span>
            <h2 className="mt-2 text-4xl font-bold tracking-tight max-md:text-3xl">
              Less setup. More content.
            </h2>
          </div>
          <div className="grid grid-cols-3 gap-5 max-md:grid-cols-1">
            {STEPS.map((step, index) => (
              <article
                className={`${card} p-7 transition-all hover:-translate-y-0.5 hover:shadow-lifted max-md:p-6`}
                key={step.title}
              >
                <div className="mb-6 flex items-center justify-between">
                  <span className={`${iconTile} size-11`}>
                    <Icon name={step.icon} />
                  </span>
                  <span className="font-display text-sm font-semibold text-slate-300">
                    0{index + 1}
                  </span>
                </div>
                <h3 className="text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-500">{step.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="mx-auto mb-20 max-w-6xl px-6 max-md:mb-12">
          <div className="relative flex items-center justify-between gap-6 overflow-hidden rounded-3xl bg-linear-to-br from-brand-600 to-brand-800 px-12 py-12 text-white shadow-lifted max-md:flex-col max-md:items-start max-md:px-7 max-md:py-9">
            <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-10 size-72 rounded-full bg-white/10 blur-2xl" />
            <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 left-1/4 size-72 rounded-full bg-sky-300/20 blur-3xl" />
            <div className="relative">
              <h2 className="text-3xl font-bold tracking-tight text-white max-md:text-2xl">
                Your next project starts with a URL.
              </h2>
              <p className="mt-2 text-brand-100">
                Keep the collection simple. Keep the content close.
              </p>
            </div>
            <Link
              className={`${btn("secondary", "lg")} relative text-brand-700 ring-0`}
              href="/register"
            >
              Create your account <Icon name="arrow" size={17} />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-8 text-[13px] text-slate-500 max-sm:flex-col max-sm:items-start">
          <Brand size="sm" />
          <span className="max-md:hidden">Built for a simpler scraping workflow.</span>
          <Link className={link} href="/login">
            Open your workspace <Icon name="arrow" size={15} />
          </Link>
        </div>
      </footer>
    </div>
  );
}
