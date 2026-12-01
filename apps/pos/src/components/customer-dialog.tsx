"use client";

import { useEffect, useState } from "react";
import { Search, UserPlus } from "lucide-react";
import type { PosCustomer } from "@cartforge/types";
import { Alert, Button, Dialog, Field, Input } from "@cartforge/ui";
import { ApiError, OfflineError } from "@/lib/api";
import type { CustomerRef } from "@/lib/db";
import { useRegister } from "@/lib/use-register";

/**
 * Who's buying (POS-2): find a customer by phone, email or name, or add one with just a
 * phone number. Offline, a new customer is kept with the sale and created when it syncs.
 */
export function CustomerDialog({
  open,
  current,
  onClose,
  onPick,
}: {
  open: boolean;
  current: CustomerRef | null;
  onClose: () => void;
  onPick: (c: CustomerRef | null) => void;
}) {
  const { register, state } = useRegister();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PosCustomer[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setResults(null);
    setAdding(false);
    setName("");
    setPhone("");
    setEmail("");
    setError(null);
  }, [open]);

  const search = async () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      setResults(await register.searchCustomers(q.trim()));
    } catch (err) {
      if (err instanceof OfflineError) {
        // Offline: start adding them with what was typed.
        setAdding(true);
        if (/\d{4,}/.test(q)) setPhone(q.trim());
        else if (q.includes("@")) setEmail(q.trim());
        else setName(q.trim());
      } else setError(err instanceof ApiError ? err.message : "Couldn't search.");
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      onPick(
        await register.addCustomer({
          ...(name.trim() && { first_name: name.trim() }),
          ...(phone.trim() && { phone: phone.trim() }),
          ...(email.trim() && { email: email.trim() }),
        }),
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? (err.fields[0]?.message ?? err.message)
          : "Couldn't add the customer.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Customer"
      footer={
        current ? (
          <Button
            variant="ghost"
            onClick={() => {
              onPick(null);
              onClose();
            }}
          >
            Remove customer from the sale
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        {error && <Alert tone="danger" title={error} />}
        {!adding ? (
          <>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void search();
              }}
            >
              <div className="relative flex-1">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-fg-subtle"
                />
                <Input
                  aria-label="Find a customer"
                  autoFocus
                  placeholder="Phone, email or name"
                  className="h-12 pl-10 text-base"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
              <Button type="submit" className="h-12" loading={busy}>
                Find
              </Button>
            </form>
            {!state.online && (
              <p className="text-xs text-fg-muted">
                Offline: you can still add a customer to this sale.
              </p>
            )}
            {results && (
              <ul className="divide-y divide-border" aria-label="Customers found">
                {results.length === 0 && (
                  <li className="py-2 text-sm text-fg-muted">No one found.</li>
                )}
                {results.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="flex w-full flex-col py-2 text-left hover:bg-surface-sunken"
                      onClick={() => {
                        onPick({ id: c.id, name: c.name, phone: c.phone, email: c.email });
                        onClose();
                      }}
                    >
                      <span className="text-sm font-medium">{c.name ?? c.phone ?? c.email}</span>
                      <span className="text-xs text-fg-muted">
                        {[c.phone, c.email].filter(Boolean).join(" · ")} · {c.orders_count} orders
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="secondary" onClick={() => setAdding(true)}>
              <UserPlus aria-hidden /> New customer
            </Button>
          </>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <Field label="Name">
              {({ id }) => (
                <Input
                  id={id}
                  autoFocus
                  value={name}
                  maxLength={100}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Field label="Phone" hint="A phone number or an email is enough">
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  type="tel"
                  value={phone}
                  maxLength={30}
                  onChange={(e) => setPhone(e.target.value)}
                />
              )}
            </Field>
            <Field label="Email">
              {({ id }) => (
                <Input
                  id={id}
                  type="email"
                  value={email}
                  maxLength={254}
                  onChange={(e) => setEmail(e.target.value)}
                />
              )}
            </Field>
            <Button
              type="submit"
              className="h-12"
              loading={busy}
              disabled={!phone.trim() && !email.trim()}
            >
              Add to the sale
            </Button>
          </form>
        )}
      </div>
    </Dialog>
  );
}
