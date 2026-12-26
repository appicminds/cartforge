"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type {
  StorefrontSignupForm,
  StorefrontSignupForms,
  StorefrontSignupResult,
} from "@cartforge/types";
import { SignupCard, Teaser, pickText, type Step } from "./signup-card";
import type { PopupsActions } from "./types";

/**
 * Popups app on the storefront: loads the forms that are on for this shopper, shows each
 * popup, slide-in or bar when its trigger fires (time, scroll, leaving, pages seen), on the
 * pages and devices it targets, and keeps it away for its wait days after a close. Footer
 * forms sit above the footer. Inside the admin's designer (`?popup_preview=1` in a frame)
 * it shows the form the designer sends instead.
 */

const KEY = "sfp";
const store = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(`${KEY}:${k}`);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(`${KEY}:${k}`, v);
    } catch {
      // Storage blocked: the form may show again next visit.
    }
  },
};
const session = {
  get(k: string): string | null {
    try {
      return sessionStorage.getItem(`${KEY}:${k}`);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      sessionStorage.setItem(`${KEY}:${k}`, v);
    } catch {
      // ignore
    }
  },
};

const HIDDEN_PATHS = ["/checkout", "/cart", "/orders", "/account", "/pages/confirm-email"];

function onPage(f: StorefrontSignupForm, path: string): boolean {
  switch (f.target.pages) {
    case "home":
      return path === "/";
    case "products":
      return path.startsWith("/products/");
    case "collections":
      return path.startsWith("/collections/") || path.startsWith("/categories/");
    case "urls":
      return f.target.urls.some((u) => u.replace(/\/+$/, "") === path.replace(/\/+$/, ""));
    default:
      return true;
  }
}

function forVisitor(f: StorefrontSignupForm, returning: boolean): boolean {
  switch (f.target.visitors) {
    case "new":
      return !returning;
    case "returning":
      return returning;
    case "not_subscribed":
      return !store.get("joined");
    default:
      return true;
  }
}

const closedRecently = (f: StorefrontSignupForm) => {
  const at = Number(store.get(`closed:${f.id}`) ?? 0);
  return at > 0 && Date.now() - at < f.wait_days * 86_400_000;
};

/** The storefront app's server actions, for the forms below. */
const Actions = createContext<PopupsActions | null>(null);
const useActions = (): PopupsActions => {
  const actions = useContext(Actions);
  if (!actions) throw new Error("SignupForms: actions missing");
  return actions;
};

export function SignupForms({
  lang,
  storeName,
  actions,
}: {
  lang: string;
  storeName: string;
  /** The storefront app's server actions (they call the API). */
  actions: PopupsActions;
}) {
  return (
    <Actions.Provider value={actions}>
      <Forms lang={lang} storeName={storeName} />
    </Actions.Provider>
  );
}

function Forms({ lang, storeName }: { lang: string; storeName: string }) {
  const { loadSignupForms } = useActions();
  const path = usePathname();
  const [data, setData] = useState<StorefrontSignupForms | null>(null);
  const [preview, setPreview] = useState<{
    form: StorefrontSignupForm;
    step: Step;
    phone: boolean;
  } | null>(null);
  const isPreview = useRef(false);

  // Designer preview: the admin frame sends the form to draw.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("popup_preview") !== "1") return;
    if (window.parent === window) return;
    isPreview.current = true;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as {
        source?: string;
        form?: StorefrontSignupForm;
        step?: "form" | "done";
        phone?: boolean;
        consent_text?: string;
      };
      if (d?.source !== "cf-popups-designer" || !d.form?.design || !Array.isArray(d.form.elements))
        return;
      setData({ forms: [], consent_text: d.consent_text ?? "", subscribed: false });
      setPreview({
        form: d.form,
        phone: d.phone === true,
        step:
          d.step === "done"
            ? {
                kind: "done",
                result: {
                  status: "subscribed",
                  code: d.form.offer.type === "none" ? null : "WELCOME-7KQ4M2XP",
                  code_ends_at: null,
                },
              }
            : { kind: "form" },
      });
    };
    window.addEventListener("message", onMsg);
    window.parent.postMessage({ source: "cf-popups-preview", type: "ready" }, "*");
    return () => window.removeEventListener("message", onMsg);
  }, []);

  useEffect(() => {
    if (isPreview.current) return;
    let live = true;
    void loadSignupForms().then((d) => live && setData(d));
    // A visit counts as returning when an earlier visit was seen on this device.
    if (!session.get("visit")) {
      session.set("visit", "1");
      session.set("returning", store.get("seen") ? "1" : "0");
      store.set("seen", String(Date.now()));
    }
    return () => {
      live = false;
    };
  }, [loadSignupForms]);

  // Pages seen this visit.
  useEffect(() => {
    if (isPreview.current) return;
    session.set("pages", String(Number(session.get("pages") ?? 0) + 1));
  }, [path]);

  if (preview && data)
    return (
      <SignupCard
        form={preview.form}
        lang={lang}
        storeName={storeName}
        consentText={data.consent_text}
        step={preview.step}
        phone={preview.phone}
        preview
        onSubmit={async () => ({ ok: false, message: "" })}
        onDone={() => {}}
        onClose={() => {}}
      />
    );
  if (!data || data.subscribed || !data.forms.length) return null;
  if (HIDDEN_PATHS.some((p) => path.startsWith(p))) return null;
  return <Live data={data} path={path} lang={lang} storeName={storeName} />;
}

function Live({
  data,
  path,
  lang,
  storeName,
}: {
  data: StorefrontSignupForms;
  path: string;
  lang: string;
  storeName: string;
}) {
  const [mobile, setMobile] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const on = () => setMobile(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  if (mobile === null) return null;
  const returning = session.get("returning") === "1";
  const fits = (f: StorefrontSignupForm) =>
    onPage(f, path) &&
    forVisitor(f, returning) &&
    f.target.devices.includes(mobile ? "mobile" : "desktop");
  const embedded = data.forms.filter((f) => f.type === "embedded" && fits(f)).slice(0, 1);
  const bar = data.forms.find((f) => f.type === "bar" && fits(f));
  const overlay = data.forms.find((f) => (f.type === "popup" || f.type === "slide_in") && fits(f));
  const common = { lang, storeName, consentText: data.consent_text, phone: mobile };
  return (
    <>
      {embedded.map((f) => (
        <FooterSlot key={f.id}>
          <Inline form={f} {...common} />
        </FooterSlot>
      ))}
      {bar && <Triggered key={bar.id} form={bar} {...common} />}
      {overlay && <Triggered key={overlay.id} form={overlay} {...common} />}
    </>
  );
}

interface FormProps {
  form: StorefrontSignupForm;
  lang: string;
  storeName: string;
  consentText: string;
  phone: boolean;
}

function joined(result: StorefrontSignupResult) {
  if (result.status !== "confirm_email") store.set("joined", "1");
}

/** A footer form: always on the page. */
function Inline(p: FormProps) {
  const { signUp, signupFormEvent } = useActions();
  const [step, setStep] = useState<Step>({ kind: "form" });
  const seen = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen.current) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !seen.current) {
        seen.current = true;
        void signupFormEvent(p.form.id, "view");
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [p.form.id, signupFormEvent]);
  return (
    <div ref={ref}>
      <SignupCard
        {...p}
        step={step}
        onSubmit={(input) => signUp(p.form.id, input)}
        onDone={(r) => {
          joined(r);
          setStep({ kind: "done", result: r });
        }}
        onClose={() => setStep({ kind: "form" })}
      />
    </div>
  );
}

/** A popup, slide-in or bar: waits for its trigger, then shows until closed. */
function Triggered(p: FormProps) {
  const { form } = p;
  const { signUp, signupFormEvent } = useActions();
  const [open, setOpen] = useState(false);
  const [teaser, setTeaser] = useState(false);
  const [step, setStep] = useState<Step>({ kind: "form" });
  const shown = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);

  const show = useCallback(() => {
    if (shown.current) return;
    shown.current = true;
    returnFocus.current = document.activeElement as HTMLElement | null;
    setOpen(true);
    void signupFormEvent(form.id, "view");
  }, [form.id, signupFormEvent]);

  useEffect(() => {
    if (store.get("joined") && form.type !== "bar") return;
    if (closedRecently(form)) {
      if (form.teaser.enabled) setTeaser(true);
      return;
    }
    const t = form.trigger;
    if (t.page_views && Number(session.get("pages") ?? 0) < t.page_views) return;
    const none = t.delay_seconds === null && t.scroll_percent === null && !t.exit_intent;
    if (none) {
      show();
      return;
    }
    const offs: (() => void)[] = [];
    if (t.delay_seconds !== null) {
      const id = setTimeout(show, t.delay_seconds * 1000);
      offs.push(() => clearTimeout(id));
    }
    if (t.scroll_percent !== null) {
      const goal = t.scroll_percent;
      const onScroll = () => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        if (max <= 0 || (window.scrollY / max) * 100 >= goal) show();
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      offs.push(() => window.removeEventListener("scroll", onScroll));
    }
    if (t.exit_intent) {
      // Desktop: the pointer leaves through the top. Phones: a quick scroll back up
      // after reading part of the page.
      const onOut = (e: MouseEvent) => {
        if (!e.relatedTarget && e.clientY <= 0) show();
      };
      let deepest = 0;
      const onScroll = () => {
        deepest = Math.max(deepest, window.scrollY);
        if (deepest > window.innerHeight && deepest - window.scrollY > window.innerHeight * 0.6)
          show();
      };
      document.addEventListener("mouseout", onOut);
      if (p.phone) window.addEventListener("scroll", onScroll, { passive: true });
      offs.push(() => {
        document.removeEventListener("mouseout", onOut);
        window.removeEventListener("scroll", onScroll);
      });
    }
    return () => offs.forEach((f) => f());
  }, [form, show, p.phone]);

  const close = useCallback(() => {
    setOpen(false);
    if (step.kind === "form") {
      store.set(`closed:${form.id}`, String(Date.now()));
      void signupFormEvent(form.id, "close");
      if (form.teaser.enabled) setTeaser(true);
    } else setTeaser(false);
    returnFocus.current?.focus?.();
  }, [form, step.kind, signupFormEvent]);

  // Escape closes; a popup takes focus on its first field.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    if (form.type === "popup") {
      const t = setTimeout(() => {
        document
          .querySelector<HTMLElement>(".sfp-overlay input[name='email']")
          ?.focus({ preventScroll: true });
      }, 50);
      return () => {
        clearTimeout(t);
        document.removeEventListener("keydown", onKey);
      };
    }
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close, form.type]);

  if (!open)
    return teaser ? (
      <Teaser
        text={pickText(form.teaser.text, p.lang, p.storeName) || "Sign up"}
        onOpen={() => {
          setTeaser(false);
          setStep({ kind: "form" });
          setOpen(true);
        }}
      />
    ) : null;

  const card = (
    <SignupCard
      {...p}
      step={step}
      onSubmit={(input) => signUp(form.id, input)}
      onDone={(r) => {
        joined(r);
        setStep({ kind: "done", result: r });
      }}
      onClose={close}
    />
  );
  return card;
}

/** Footer forms go in the slot the layout keeps just above the footer. */
function FooterSlot({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.getElementById(FOOTER_SLOT)), []);
  return el ? createPortal(children, el) : null;
}

export const FOOTER_SLOT = "sfp-footer-slot";
