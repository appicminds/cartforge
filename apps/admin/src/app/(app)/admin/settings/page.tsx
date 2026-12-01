import { redirect } from "next/navigation";

/** Settings opens on General. */
export default function SettingsIndex() {
  redirect("/admin/settings/general");
}
