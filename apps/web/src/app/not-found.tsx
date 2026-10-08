import Link from "next/link";
import { button, eyebrow } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 p-7.5 text-center">
      <span className={eyebrow}>404</span>
      <h1>This page isn’t here.</h1>
      <Link className={button("dark")} href="/dashboard">
        Go to dashboard
      </Link>
    </main>
  );
}
