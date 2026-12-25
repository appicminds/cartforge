"use client";

import { useParams } from "next/navigation";
import { CreateForm } from "@/components/apps/popups/create-form";

/** Apps → Popups → Forms → Create form. */
export default function AppNewFormPage() {
  const { key } = useParams<{ key: string }>();
  return key === "popups" ? <CreateForm /> : null;
}
