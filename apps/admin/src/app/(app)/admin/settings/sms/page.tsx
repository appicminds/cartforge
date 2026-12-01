"use client";

import { useEffect, useState } from "react";
import { PERMISSIONS } from "@cartforge/types";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useSession } from "@/lib/session";
import { useSaveSmsSettings, useSmsSettings } from "@/lib/sms";

/**
 * Settings → SMS (POS-2): registers can text customers their receipt. Uses the store's own
 * Twilio account; credentials are encrypted and never shown again.
 */
export default function SmsSettingsPage() {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.STORE_SETTINGS_WRITE);
  const settings = useSmsSettings();
  const save = useSaveSmsSettings();
  const toast = useToast();
  const [provider, setProvider] = useState<"twilio" | "log">("twilio");
  const [sender, setSender] = useState("");
  const [sid, setSid] = useState("");
  const [token, setToken] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settings.data === undefined) return;
    setProvider(settings.data?.provider ?? "twilio");
    setSender(settings.data?.sender ?? "");
    setEnabled(settings.data?.enabled ?? true);
  }, [settings.data]);

  const has = settings.data?.has_credentials ?? false;

  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync({
        provider,
        sender,
        enabled,
        ...(provider === "twilio" && sid.trim() && { account_sid: sid.trim() }),
        ...(provider === "twilio" && token.trim() && { auth_token: token.trim() }),
      });
      setSid("");
      setToken("");
      toast.success("SMS settings saved");
    } catch (err) {
      setError(
        err instanceof ApiError ? (err.fields[0]?.message ?? err.message) : "Couldn't save.",
      );
    }
  };

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        title="SMS"
        description="Text customers their receipt from your shop's registers."
      />
      {settings.isPending ? (
        <Skeleton className="h-48" />
      ) : (
        <Card>
          <CardHeader title="Text message provider" />
          <CardBody>
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              {error && <Alert tone="danger" title={error} />}
              <Field label="Provider">
                {({ id }) => (
                  <Select
                    id={id}
                    disabled={!canEdit}
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as "twilio" | "log")}
                  >
                    <option value="twilio">Twilio</option>
                    <option value="log">Test mode (nothing is sent)</option>
                  </Select>
                )}
              </Field>
              <Field label="Sender" hint="Your Twilio number (e.g. +1 555 0100) or sender ID">
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    disabled={!canEdit}
                    maxLength={40}
                    value={sender}
                    onChange={(e) => setSender(e.target.value)}
                  />
                )}
              </Field>
              {provider === "twilio" && (
                <>
                  <Field
                    label="Account SID"
                    hint={has ? "Saved. Enter both fields to replace." : undefined}
                  >
                    {({ id, describedBy }) => (
                      <Input
                        id={id}
                        aria-describedby={describedBy}
                        disabled={!canEdit}
                        autoComplete="off"
                        value={sid}
                        onChange={(e) => setSid(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="Auth token">
                    {({ id }) => (
                      <Input
                        id={id}
                        type="password"
                        disabled={!canEdit}
                        autoComplete="new-password"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                      />
                    )}
                  </Field>
                </>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                Send receipts by text message
              </label>
              {canEdit && (
                <div>
                  <Button type="submit" loading={save.isPending} disabled={!sender.trim()}>
                    Save
                  </Button>
                </div>
              )}
            </form>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
