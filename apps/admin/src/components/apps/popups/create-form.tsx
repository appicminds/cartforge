"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, BadgePercent, Check, Mail } from "lucide-react";
import {
  SIGNUP_GOALS,
  SIGNUP_GOAL_LABELS,
  SIGNUP_LAYOUTS,
  type SignupGoal,
  type SignupLayout,
} from "@cartforge/types";
import { Alert, Button, Card, cn, Skeleton, useToast } from "@cartforge/ui";
import { useFormAction, useSignupTemplates } from "@/lib/popups";
import { LayoutThumb } from "@shopsyard-app/popups/admin";

const BASE = "/admin/apps/popups/forms";

/**
 * Create form: first what it's for (a discount code or emails only), then a template or
 * Start from scratch. Any template works with either goal.
 */
export function CreateForm() {
  const params = useSearchParams();
  const asked = params.get("layout") as SignupLayout | null;
  const preset = asked && SIGNUP_LAYOUTS.includes(asked) ? asked : null;
  const [goal, setGoal] = useState<SignupGoal>(preset === "footer_form" ? "signup" : "discount");
  const templates = useSignupTemplates(goal);
  const action = useFormAction();
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState<SignupLayout | null>(null);

  const create = (layout: SignupLayout) => {
    setPicked(layout);
    action.mutate(
      { kind: "create", body: { layout, goal } },
      {
        onSuccess: (f) => f && router.push(`${BASE}/${f.id}?new=1`),
        onError: (e) => {
          setPicked(null);
          toast.error(e.message);
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href={BASE}
          className="inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg"
        >
          <ArrowLeft aria-hidden className="size-4" /> Forms
        </Link>
        <h2 className="mt-2 text-lg font-semibold text-fg">Create a form</h2>
        <p className="text-sm text-fg-muted">
          Every form uses your theme&apos;s fonts, colours and buttons. You can change everything
          after.
        </p>
      </div>

      <section aria-labelledby="goal" className="flex flex-col gap-3">
        <h3 id="goal" className="text-sm font-semibold text-fg">
          1. What do you want to give subscribers?
        </h3>
        <div role="radiogroup" aria-labelledby="goal" className="grid gap-3 sm:grid-cols-2">
          {SIGNUP_GOALS.map((g) => {
            const on = g === goal;
            const Icon = g === "discount" ? BadgePercent : Mail;
            return (
              <button
                key={g}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setGoal(g)}
                className={cn(
                  "flex items-start gap-3 rounded-xl border bg-surface p-4 text-left shadow-card transition-colors",
                  on
                    ? "border-primary ring-1 ring-primary"
                    : "border-border hover:border-border-strong",
                )}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Icon aria-hidden className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-fg">{SIGNUP_GOAL_LABELS[g].label}</span>
                  <span className="block text-sm text-fg-muted">
                    {SIGNUP_GOAL_LABELS[g].description}
                  </span>
                </span>
                {on && <Check aria-hidden className="size-5 text-primary" />}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="tpl" className="flex flex-col gap-3">
        <h3 id="tpl" className="text-sm font-semibold text-fg">
          2. Pick a template
        </h3>
        {templates.isError ? (
          <Alert tone="danger" title="Couldn't load templates">
            {templates.error.message}
          </Alert>
        ) : !templates.data ? (
          <Skeleton className="h-80 w-full" />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {templates.data.map((t) => (
              <li key={t.layout}>
                <Card
                  className={cn(
                    "flex h-full flex-col overflow-hidden",
                    preset === t.layout && "ring-2 ring-primary",
                  )}
                >
                  <LayoutThumb
                    layout={t.layout}
                    className="w-full rounded-none border-0 border-b"
                  />
                  <div className="flex flex-1 flex-col gap-1 p-4">
                    <span className="font-medium text-fg">{t.name}</span>
                    <span className="text-sm text-fg-muted">{t.description}</span>
                    <Button
                      className="mt-3 self-start"
                      size="sm"
                      variant={t.layout === "blank" ? "secondary" : "primary"}
                      disabled={action.isPending}
                      onClick={() => create(t.layout)}
                      aria-label={`Use ${t.name}`}
                    >
                      {picked === t.layout ? "Creating…" : t.layout === "blank" ? "Start" : "Use"}
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
