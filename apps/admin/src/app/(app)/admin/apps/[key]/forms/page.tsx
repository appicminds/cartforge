"use client";

import { useParams } from "next/navigation";
import { FormsList } from "@/components/apps/popups/forms-list";

/** Apps → Popups → Forms. */
export default function AppFormsPage() {
  const { key } = useParams<{ key: string }>();
  return key === "popups" ? <FormsList /> : null;
}
