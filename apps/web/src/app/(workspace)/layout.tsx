import { requireUser } from "@/lib/server";
import { Workspace } from "@/components/workspace";
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  return <Workspace email={user.email}>{children}</Workspace>;
}
