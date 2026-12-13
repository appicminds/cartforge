import { ArrowRight } from "lucide-react";
import { SIGNUP_URL } from "@/lib/site/site";

/**
 * "Enter your email → Start for free". A plain GET form to the app's sign-up
 * page, which fills in the email (works without JavaScript).
 */
export function SignupForm({
  id,
  tone = "dark",
  note = "Free during beta. No credit card needed.",
}: {
  id: string;
  tone?: "dark" | "light";
  note?: string;
}) {
  const onDark = tone === "dark";
  return (
    <div className="flex w-full max-w-[500px] flex-col gap-2.5">
      <form
        action={SIGNUP_URL}
        method="get"
        className={`flex flex-col gap-2 rounded-3xl border p-1.5 sm:h-[60px] sm:flex-row sm:items-center sm:rounded-full ${onDark ? "border-line-dark bg-ink" : "border-line bg-paper"}`}
      >
        <label htmlFor={id} className="sr-only">
          Email address
        </label>
        <input
          id={id}
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="Enter your email address"
          className={`min-w-0 flex-1 rounded-full bg-transparent px-3.5 py-3 text-base outline-none ${onDark ? "text-white placeholder:text-fg-inverse-muted" : "text-fg placeholder:text-fg-muted"}`}
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 rounded-full bg-ember px-[22px] py-3.5 text-[15px] font-semibold leading-5 text-white hover:bg-ember-hover"
        >
          Start for free <ArrowRight aria-hidden className="size-4" />
        </button>
      </form>
      {note && (
        <p className={`text-sm ${onDark ? "text-fg-inverse-muted" : "text-fg-muted"}`}>{note}</p>
      )}
    </div>
  );
}
