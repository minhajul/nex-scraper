import type { RegistrationStatus } from "@nex/shared";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/next-path";
import { apiGetJson, currentUser } from "@/lib/server";
import { AuthForm } from "./auth-form";

export type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

/** The /login and /register pages. A browser that is already signed in goes straight on. */
export async function AuthPage({ searchParams, register = false }: { searchParams: SearchParams; register?: boolean }) {
  // Where to go after signing in, such as the page whose session ran out.
  const next = safeNextPath((await searchParams).next);
  const [user, registration] = await Promise.all([
    currentUser(),
    // Public: no session needed, so it never sends the browser to sign in.
    register ? apiGetJson<RegistrationStatus>("auth/registration", 5_000) : null,
  ]);
  if (user) redirect(next ?? "/dashboard");
  // When the API can't say, the form is shown: signing up then reports the API's own answer.
  const closed = registration?.data?.open === false;
  return <AuthForm register={register} closed={closed} next={next} />;
}
