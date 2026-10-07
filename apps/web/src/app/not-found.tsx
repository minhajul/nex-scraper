import Link from "next/link";
export default function NotFound() {
  return (
    <main className="error-page">
      <span className="eyebrow">404</span>
      <h1>This page isn’t here.</h1>
      <Link className="button dark" href="/dashboard">
        Go to dashboard
      </Link>
    </main>
  );
}
