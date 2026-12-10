import { AuthPage, type SearchParams } from "@/components/auth-page";
export const metadata = { title: "Create account" };
export default function Register({ searchParams }: { searchParams: SearchParams }) {
  return <AuthPage searchParams={searchParams} register />;
}
