/**
 * Customer-facing display (POS-4): the register publishes what the customer should see,
 * and /pos/display (a second window on a monitor facing the customer, on the same
 * computer or tablet) shows it. Same-browser only: BroadcastChannel, nothing leaves the
 * device.
 */
export const DISPLAY_CHANNEL = "cartforge-pos-display";

export interface DisplayLine {
  title: string;
  detail: string;
  quantity: number;
  total_minor: number;
}

export interface DisplayState {
  store: string;
  logo_url: string | null;
  currency: string;
  locale: string;
  lines: DisplayLine[];
  subtotal_minor: number;
  discount_minor: number;
  tax_minor: number;
  total_minor: number;
  /** While the customer pays by phone. */
  pay: { url: string; provider: string; amount_minor: number; status: string } | null;
  /** After the sale: "Thank you", with change. */
  done: { change_minor: number } | null;
}

type Message = { type: "state"; state: DisplayState | null } | { type: "hello" };

let channel: BroadcastChannel | null = null;
let current: DisplayState | null = null;

function open(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!channel) {
    channel = new BroadcastChannel(DISPLAY_CHANNEL);
    // A display that opens late asks for the current screen.
    channel.onmessage = (e: MessageEvent<Message>) => {
      if (e.data?.type === "hello") channel?.postMessage({ type: "state", state: current });
    };
  }
  return channel;
}

/** Register side: replace parts of what the customer sees. */
export function publishDisplay(patch: Partial<DisplayState> | null) {
  current = patch === null ? null : ({ ...(current ?? {}), ...patch } as DisplayState);
  open()?.postMessage({ type: "state", state: current } satisfies Message);
}

/** Display side: follow the register. Returns an unsubscribe function. */
export function watchDisplay(onState: (s: DisplayState | null) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const ch = new BroadcastChannel(DISPLAY_CHANNEL);
  ch.onmessage = (e: MessageEvent<Message>) => {
    if (e.data?.type === "state") onState(e.data.state);
  };
  ch.postMessage({ type: "hello" } satisfies Message);
  return () => ch.close();
}
