import Link from "next/link";
import { Icon } from "@/components/icon";
import { btn, card, iconTile } from "@/components/ui";

/** An unknown scrape id, or one that was deleted. Shown inside the workspace. */
export default function ScrapeNotFound() {
  return (
    <section className={`${card} flex flex-col items-center px-6 py-16 text-center max-md:px-4 max-md:py-12`}>
      <span className={iconTile("lg")}>
        <Icon name="files" size={22} />
      </span>
      <h1 className="mt-6 text-2xl font-bold tracking-tight">This scrape doesn’t exist or was deleted</h1>
      <p className="mt-2 max-w-sm text-sm text-slate-500">Check the link, or find it among your other scrapes.</p>
      <Link className={`${btn("primary")} mt-8`} href="/scrapes">
        All scrapes <Icon name="arrow" size={16} />
      </Link>
    </section>
  );
}
