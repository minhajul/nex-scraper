import { AuthPage, type SearchParams } from "@/components/auth-page";
export const metadata = { title: "Sign in" };
export default function Login({ searchParams }: { searchParams: SearchParams }) {
  return <AuthPage searchParams={searchParams} />;
}
