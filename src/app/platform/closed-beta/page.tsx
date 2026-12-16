import { redirect } from "next/navigation";

// Keep old bookmarks working. The account directory enforces platform-owner access.
export default function LegacyClosedBetaPage() {
  redirect("/platform/accounts");
}
