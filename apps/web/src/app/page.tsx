import Link from "next/link";
import { Brand, Icon } from "@/components/icon";
import {
  badge,
  button,
  dot,
  eyebrow,
  featureIcon,
  textLink,
} from "@/components/ui";

export default function Home() {
  return (
    <div className="bg-sage-50 bg-[radial-gradient(ellipse_at_75%_22%,color-mix(in_srgb,var(--color-sage-250)_56%,transparent),transparent_45%)]">
      <header className="mx-auto flex h-25 max-w-[1200px] items-center justify-between px-8 max-md:h-20 max-md:px-5.5">
        <Link href="/" aria-label="Nex Scraper home">
          <Brand />
        </Link>
        <nav className="flex items-center gap-7.5 text-13 text-sage-650 max-md:gap-4">
          <a className="max-md:hidden" href="#how-it-works">
            How it works
          </a>
          <Link href="/login">Sign in</Link>
          <Link className={button("dark", "sm")} href="/register">
            Get started <Icon name="arrow" size={16} />
          </Link>
        </nav>
      </header>
      <main>
        <section className="mx-auto grid min-h-[570px] max-w-[1200px] grid-cols-[1.1fr_1fr] items-center gap-17.5 px-8 pt-18.75 pb-22.5 max-lg:gap-8.75 max-md:grid-cols-1 max-md:gap-10.5 max-md:px-6 max-md:pt-10 max-md:pb-15 xl:min-h-[620px]">
          <div>
            <span className={eyebrow}>
              <span className={dot} /> A simpler way to collect the web
            </span>
            <h1 className="my-5.25 text-57 leading-[1.15] tracking-[-0.055em] text-sage-950 max-lg:text-46 max-md:text-47">
              From a URL.
              <br />
              To <span className="text-sage-700">usable content.</span>
            </h1>
            <p className="max-w-[440px] text-16 leading-[1.9] max-md:max-w-[500px] max-md:text-15">
              Turn web pages into clean Markdown. Scrape a page or explore a
              website, follow every job, and keep your content in one calm
              workspace.
            </p>
            <div className="mt-7.5 flex items-center gap-6.5">
              <Link className={button("dark")} href="/register">
                Start scraping <Icon name="arrow" size={18} />
              </Link>
              <a className={textLink} href="#how-it-works">
                See how it works ↗
              </a>
            </div>
            <div className="mt-5.75 flex gap-5.5 text-11 text-sage-600 max-lg:gap-3 max-lg:text-10">
              <span className="flex items-center gap-1.25">
                <Icon name="check" size={15} /> No API key to remember
              </span>
              <span className="flex items-center gap-1.25">
                <Icon name="check" size={15} /> Your own scrape history
              </span>
            </div>
          </div>
          <div className="rotate-1 rounded-16 border border-sage-300 bg-white shadow-[0_20px_60px_color-mix(in_srgb,var(--color-sage-950)_6%,transparent)] max-md:m-auto max-md:w-full max-md:max-w-[500px] max-md:rotate-0">
            <div className="flex items-center justify-between border-b border-sage-150 px-5 py-4.25 text-11 text-sage-600">
              <span className="text-8 tracking-[4px] text-sage-350">● ● ●</span>
              <span>Your next scrape</span>
              <span className={badge("completed")}>Example</span>
            </div>
            <div className="p-6.5">
              <span className="text-9 font-semibold tracking-[0.1em] text-sage-450">
                SOURCE URL
              </span>
              <div className="mt-2.25 flex items-center gap-2.75 rounded-8 border border-sage-250 bg-sage-50 p-3.25 text-14">
                <Icon name="globe" className="text-sage-500" /> https://example.com
              </div>
              <div className="my-6 flex items-center gap-3 text-11 text-sage-500">
                <span className="flex items-center gap-1.75">
                  <Icon name="link" size={16} /> Fetch
                </span>
                <i className="flex-1 border-t border-dashed border-sage-300" />
                <span className="flex items-center gap-1.75">
                  <Icon name="files" size={16} /> Extract
                </span>
                <i className="flex-1 border-t border-dashed border-sage-300" />
                <span className="flex items-center gap-1.75 text-emerald-600">
                  <Icon name="check" size={16} /> Ready
                </span>
              </div>
              <div className="rounded-9 border border-sage-150 bg-sage-50 px-4.5 py-6 font-mono text-11 leading-[1.8] text-sage-900 max-lg:text-10">
                <div>
                  <span className="text-plum-400">#</span> Example Domain
                </div>
                <br />
                <div className="text-slate-500">
                  This domain is for use in illustrative
                </div>
                <div className="text-slate-500">examples in documents.</div>
                <br />
                <div className="text-moss-500">
                  [Learn more](https://iana.org/domains)
                </div>
              </div>
              <div className="mt-4.5 flex justify-between text-9 text-sage-500">
                <span className="flex items-center gap-1.5">
                  <span className={dot} /> Clean Markdown
                </span>
                <span>Ready for your next step</span>
              </div>
            </div>
          </div>
        </section>
        <section
          id="how-it-works"
          className="mx-auto max-w-[1200px] px-8 pt-8.75 pb-18.75 max-md:px-6 max-md:pt-7.5 max-md:pb-11.25"
        >
          <div className="mb-9 text-center">
            <span className={eyebrow}>A SMALL WORKFLOW. A USEFUL RESULT.</span>
            <h2 className="mt-3 text-32">Less setup. More content.</h2>
          </div>
          <div className="grid grid-cols-3 gap-5.5 max-md:grid-cols-1">
            {[
              [
                "link",
                "01",
                "Paste a URL",
                "Start with a single page, or crawl up to 25 pages on the same website.",
              ],
              [
                "clock",
                "02",
                "Follow the progress",
                "Know what’s queued, running, ready, or needs another try.",
              ],
              [
                "files",
                "03",
                "Make it yours",
                "Read, copy, and download your Markdown. Find it again in your history.",
              ],
            ].map(([icon, number, title, text]) => (
              <article
                className="rounded-12 border border-sage-250 bg-white/50 p-6.25 max-md:p-6"
                key={number}
              >
                <div className="mb-6.25 flex items-center justify-between text-11 text-sage-400 max-md:mb-4.25">
                  <span className={featureIcon}>
                    <Icon name={icon as "link"} />
                  </span>
                  <span>{number}</span>
                </div>
                <h3 className="mb-2.75 text-18">{title}</h3>
                <p className="text-13 leading-[1.9]">{text}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="mx-auto mb-15 flex max-w-[1136px] items-center justify-between rounded-14 bg-sage-200 p-9.5 max-lg:mx-8 max-md:mx-6 max-md:mb-10 max-md:flex-col max-md:items-start max-md:gap-6.25 max-md:p-7">
          <div>
            <h2 className="mb-2 text-24 max-md:text-25">
              Your next project starts with a URL.
            </h2>
            <p>Keep the collection simple. Keep the content close.</p>
          </div>
          <Link className={button("dark")} href="/register">
            Create your account <Icon name="arrow" size={18} />
          </Link>
        </section>
      </main>
      <footer className="mx-auto flex max-w-[1200px] items-center justify-between border-t border-sage-250 px-8 py-7.5 text-11 text-sage-500 max-md:flex-wrap max-md:gap-5 max-md:p-6">
        <Brand size="footer" className="max-md:hidden" />
        <span className="max-md:hidden">Built for a simpler scraping workflow.</span>
        <Link href="/login">Open your workspace ↗</Link>
      </footer>
    </div>
  );
}
