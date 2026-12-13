"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { DetailResponse, ReviewView } from "@cartforge/types";
import { Button, Dialog, Field, Textarea, useToast } from "@cartforge/ui";
import { apiRequest } from "@/lib/api-client";
import { storeKey, useSession } from "@/lib/session";

/** Reply privately: an email to the reviewer, never shown on the site. */
export function PrivateReplyDialog({
  review,
  open,
  onClose,
}: {
  review: ReviewView;
  open: boolean;
  onClose: () => void;
}) {
  const storeId = useSession().store?.store_id;
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: (message: string) =>
      apiRequest<DetailResponse<{ sent_at: string }>>(`/reviews/${review.id}/private-reply`, {
        storeId,
        method: "POST",
        body: { message },
      }),
    onSuccess: () => {
      toast.success(`Reply emailed to ${review.author_name}`);
      setText("");
      onClose();
      void qc.invalidateQueries({ queryKey: storeKey(storeId, "reviews") });
    },
    onError: (e) => toast.error(e.message),
  });
  const empty = !text.trim();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Reply privately to ${review.author_name}`}
      description="Sent by email from your store. It isn't shown on your site. Their answer comes to your store's contact email."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={empty || send.isPending} onClick={() => send.mutate(text.trim())}>
            {send.isPending ? "Sending…" : "Send email"}
          </Button>
        </>
      }
    >
      <Field label="Message" hint={`To ${review.author_email}`}>
        {({ id, describedBy }) => (
          <Textarea
            id={id}
            aria-describedby={describedBy}
            rows={6}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
      </Field>
    </Dialog>
  );
}
