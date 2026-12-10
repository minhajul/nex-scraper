import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { safeNextPath } from "@/lib/next-path";
import { currentUser } from "@/lib/server";
export const metadata = { title: "Create account" };
export default async function Register({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Where to go after signing in, such as the page whose session ran out.
  const next = safeNextPath((await searchParams).next);
  if (await currentUser()) redirect(next ?? "/dashboard");
  return <AuthForm register next={next} />;
}
