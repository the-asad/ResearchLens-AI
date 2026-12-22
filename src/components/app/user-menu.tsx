import { LogOut } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";

/** The account: who is signed in, and the way out. The address is hidden where there is no room for it. */
export async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;
  const email = user.email ?? "";
  return (
    <form action={signOut} className="account">
      <span className="account-initial" title={email || undefined} aria-hidden>{(email || "?").charAt(0).toUpperCase()}</span>
      <span className="account-email" title={email || undefined}><span className="sr-only">Signed in as </span>{email}</span>
      <button type="submit" aria-label="Sign out" title="Sign out"><LogOut className="size-4" aria-hidden /></button>
    </form>
  );
}
