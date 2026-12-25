"use client";

import { useParams } from "next/navigation";
import { FormDesigner } from "@/components/apps/popups/form-designer";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Apps → Popups → a form's designer. */
export default function AppFormPage() {
  const { key, id } = useParams<{ key: string; id: string }>();
  if (key !== "popups" || !UUID.test(id)) return null;
  return <FormDesigner id={id} />;
}
