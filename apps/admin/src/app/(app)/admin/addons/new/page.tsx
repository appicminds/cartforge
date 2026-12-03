"use client";

import { PageHeader } from "@cartforge/ui";
import { AddonEditor } from "@/components/products/addon-editor";

export default function NewAddonPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Create add-on"
        description="A choice shoppers make on the product page, like a sheila: included, or an upgrade for a little more."
      />
      <AddonEditor group={null} />
    </div>
  );
}
