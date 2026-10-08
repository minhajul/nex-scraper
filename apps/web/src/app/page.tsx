import Link from "next/link";
import { Brand, Icon } from "@/components/icon";

export default function Home() {
  return (
    <div className="landing">
      <header className="marketing-nav">
        <Link href="/" aria-label="Nex Scraper home">
          <Brand />
        </Link>
        <nav>
          <a href="#how-it-works">How it works</a>
          <Link href="/login">Sign in</Link>
          <Link className="button small dark" href="/register">
            Get started <Icon name="arrow" size={16} />
          </Link>
        </nav>
      </header>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">
              <span className="dot" /> A simpler way to collect the web
            </span>
            <h1>
              From a URL.
              <br />
              To <span>usable content.</span>
            </h1>
            <p>
              Turn web pages into clean Markdown. Scrape a page or explore a
              website, follow every job, and keep your content in one calm
              workspace.
            </p>
            <div className="hero-actions">
              <Link className="button dark" href="/register">
                Start scraping <Icon name="arrow" size={18} />
              </Link>
              <a className="text-link" href="#how-it-works">
                See how it works ↗
              </a>
            </div>
            <div className="hero-notes">
              <span>
                <Icon name="check" size={15} /> No API key to remember
              </span>
              <span>
                <Icon name="check" size={15} /> Your own scrape history
              </span>
            </div>
          </div>
          <div className="hero-preview">
            <div className="preview-top">
              <span className="mini-dots">● ● ●</span>
              <span>Your next scrape</span>
              <span className="badge completed">Example</span>
            </div>
            <div className="preview-body">
              <span className="label">SOURCE URL</span>
              <div className="preview-url">
                <Icon name="globe" /> https://example.com
              </div>
              <div className="preview-flow">
                <span>
                  <Icon name="link" size={16} /> Fetch
                </span>
                <i />
                <span>
                  <Icon name="files" size={16} /> Extract
                </span>
                <i />
                <span className="green">
                  <Icon name="check" size={16} /> Ready
                </span>
              </div>
              <div className="preview-code">
                <div>
                  <span className="code-purple">#</span> Example Domain
                </div>
                <br />
                <div className="muted">
                  This domain is for use in illustrative
                </div>
                <div className="muted">examples in documents.</div>
                <br />
                <div className="code-green">
                  [Learn more](https://iana.org/domains)
                </div>
              </div>
              <div className="preview-footer">
                <span>
                  <span className="dot" /> Clean Markdown
                </span>
                <span>Ready for your next step</span>
              </div>
            </div>
          </div>
        </section>
        <section id="how-it-works" className="features">
          <div className="section-intro">
            <span className="eyebrow">A SMALL WORKFLOW. A USEFUL RESULT.</span>
            <h2>Less setup. More content.</h2>
          </div>
          <div className="feature-grid">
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
              <article className="feature" key={number}>
                <div className="feature-top">
                  <span className="feature-icon">
                    <Icon name={icon as "link"} />
                  </span>
                  <span>{number}</span>
                </div>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="landing-cta">
          <div>
            <h2>Your next project starts with a URL.</h2>
            <p>Keep the collection simple. Keep the content close.</p>
          </div>
          <Link className="button dark" href="/register">
            Create your account <Icon name="arrow" size={18} />
          </Link>
        </section>
      </main>
      <footer className="marketing-footer">
        <Brand size="footer" />
        <span>Built for a simpler scraping workflow.</span>
        <Link href="/login">Open your workspace ↗</Link>
      </footer>
    </div>
  );
}
