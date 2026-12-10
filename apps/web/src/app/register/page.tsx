import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { currentUser } from "@/lib/server";
export const metadata = { title: "Create account" };
export default async function Register() {
  if (await currentUser()) redirect("/dashboard");
  return <AuthForm register />;
}
