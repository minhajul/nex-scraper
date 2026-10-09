import Link from "next/link";
import { Icon } from "@/components/icon";
import { btn } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
      <span className="bg-linear-to-br from-brand-500 to-sky-400 bg-clip-text font-display text-7xl font-extrabold tracking-tight text-transparent">
        404
      </span>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">
        This page isn’t here.
      </h1>
      <p className="mt-2 text-sm text-slate-500">
        It may have moved, or the link might be mistyped.
      </p>
      <Link className={`${btn("primary")} mt-8`} href="/dashboard">
        Go to dashboard <Icon name="arrow" size={16} />
      </Link>
    </main>
  );
}
