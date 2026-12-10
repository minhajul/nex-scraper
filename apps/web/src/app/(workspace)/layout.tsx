import { Workspace } from "@/components/workspace";
import { getCapabilities, requireUser } from "@/lib/server";
export default async function Layout({ children }: { children: React.ReactNode }) {
  const [user, capabilities] = await Promise.all([requireUser(), getCapabilities()]);
  return (
    <Workspace email={user.email} capabilities={capabilities}>
      {children}
    </Workspace>
  );
}
