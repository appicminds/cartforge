"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { findApp } from "@cartforge/types";

/** An app's address opens its first tab (keeping ?welcome=1 from Install). */
export default function InstalledAppHome() {
  const { key } = useParams<{ key: string }>();
  const router = useRouter();
  const first = findApp(key)?.tabs[0]?.key;
  useEffect(() => {
    if (first) router.replace(`/admin/apps/${key}/${first}${window.location.search}`);
  }, [first, key, router]);
  return null;
}
