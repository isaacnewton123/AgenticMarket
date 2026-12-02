import { redirect } from "next/navigation";

export default function LegacyMarketsRedirect() {
  redirect("/market");
}
