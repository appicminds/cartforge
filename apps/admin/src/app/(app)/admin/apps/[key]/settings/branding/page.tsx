import { redirect } from "next/navigation";

/** Settings → Branding is now Settings → Look; old links still work. */
export default async function AppBrandingPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  redirect(`/admin/apps/${encodeURIComponent(key)}/settings/look`);
}
