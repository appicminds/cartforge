import { createHmac } from "node:crypto";
import { expect, request as pwRequest, test } from "@playwright/test";
import { ADMIN, PIN, adminApi, pairAndOpen, sell, setupShop } from "./helpers";

/**
 * POS-4 gate (docs/POS.md): a cash sale opens the drawer and prints without a dialog; a
 * wallet payment by QR completes the sale with nobody typing a reference. Also camera
 * scanning and the customer screen. Printers and cameras are stood in for in the browser.
 */
const RUN = `hw${Date.now().toString(36)}`;
const SALT = "e2esalt";

/** What the JazzCash adapter signs (see the API's jazzcashHash). */
const jazzcashHash = (fields: Record<string, string>) => {
  const values = Object.keys(fields)
    .filter((k) => k.startsWith("pp_") && k !== "pp_SecureHash")
    .sort()
    .map((k) => fields[k] ?? "")
    .filter((v) => v !== "");
  return createHmac("sha256", SALT)
    .update([SALT, ...values].join("&"))
    .digest("hex")
    .toUpperCase();
};

/** A fake USB receipt printer, a camera, and a barcode reader the test controls. */
const DEVICES = () => {
  const w = window as unknown as Record<string, unknown>;
  w.__usb = [] as number[][];
  w.__printed = 0;
  const dev = {
    vendorId: 0x0416,
    productId: 0x5011,
    serialNumber: "XP-1",
    productName: "XP-80 Thermal",
    opened: false,
    configuration: null as null | { interfaces: object[] },
    async open() {
      this.opened = true;
    },
    async selectConfiguration() {
      this.configuration = {
        interfaces: [
          {
            interfaceNumber: 0,
            claimed: false,
            alternate: { endpoints: [{ endpointNumber: 1, direction: "out", type: "bulk" }] },
          },
        ],
      };
    },
    async claimInterface() {
      (this.configuration!.interfaces[0] as { claimed: boolean }).claimed = true;
    },
    async transferOut(_ep: number, data: Uint8Array) {
      (w.__usb as number[][]).push(Array.from(data));
      return { status: "ok" };
    },
  };
  let granted = localStorage.getItem("cartforge-pos-printer")?.includes('"usb"') ?? false;
  Object.defineProperty(navigator, "usb", {
    value: {
      async requestDevice() {
        granted = true;
        return dev;
      },
      async getDevices() {
        return granted ? [dev] : [];
      },
    },
  });
  window.print = () => {
    w.__printed = (w.__printed as number) + 1;
  };
  navigator.mediaDevices.getUserMedia = async () => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 48;
    c.getContext("2d")!.fillRect(0, 0, 64, 48);
    return c.captureStream();
  };
  w.BarcodeDetector = class {
    async detect() {
      return w.__barcode ? [{ rawValue: w.__barcode as string }] : [];
    }
  };
};

const bytesText = (b: number[]) => String.fromCharCode(...b);

test("cash sale prints on the USB printer and opens the drawer; camera scanning", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(DEVICES);
  const { call, userId } = await adminApi(request);
  const SKU = `HW-${RUN}`;
  const CODE = `H${RUN.slice(-5).toUpperCase()}`;
  const { shop } = await setupShop(call, userId, RUN, {
    title: `Lamp ${RUN}`,
    sku: SKU,
    price_minor: 2500,
    stock: 5,
    code: CODE,
  });
  await pairAndOpen(page, call, shop.id, CODE, "1000", undefined, { auto_print: true });

  // Set up the receipt printer once on this device.
  await page.getByRole("button", { name: "Printer" }).click();
  const dialog = page.getByRole("dialog", { name: "Receipt printer" });
  await dialog.getByLabel("Print receipts with").selectOption("usb");
  await dialog.getByRole("button", { name: "Choose printer" }).click();
  await expect(dialog.getByText("Connected to XP-80 Thermal.")).toBeVisible();
  await dialog.getByRole("button", { name: "Print a test page" }).click();
  await expect(dialog.getByText("Test page sent.")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  expect(await page.evaluate(() => (window as unknown as { __usb: number[][] }).__usb.length)).toBe(
    1,
  );

  // Scan with the camera instead of a scanner.
  await page.evaluate((sku) => ((window as unknown as { __barcode: string }).__barcode = sku), SKU);
  await page.getByRole("button", { name: "Scan with the camera" }).click();
  await expect(page.getByRole("dialog", { name: "Scan with the camera" })).toBeHidden();
  await expect(
    page.getByRole("list", { name: "Sale items" }).getByText(`Lamp ${RUN}`),
  ).toBeVisible();

  // Cash: the drawer opens and the receipt prints, with no print dialog.
  await page.getByRole("button", { name: /^Charge/ }).click();
  const charge = page.getByRole("dialog", { name: /^Charge/ });
  await charge.getByRole("button", { name: "Cash" }).click();
  await charge.getByRole("button", { name: /^Exact/ }).click();
  await charge.getByRole("button", { name: "Complete sale" }).click();
  await expect(page.getByRole("dialog", { name: /^Receipt/ })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __usb: number[][] }).__usb.length))
    .toBe(2);
  const job = await page.evaluate(() => (window as unknown as { __usb: number[][] }).__usb[1]!);
  // ESC @ (initialise), then the drawer pulse, then the receipt.
  expect(job.slice(0, 7)).toEqual([0x1b, 0x40, 0x1b, 0x70, 0x00, 0x19, 0xfa]);
  expect(bytesText(job)).toContain(`Lamp ${RUN}`);
  expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(0);

  // Reprinting from the receipt goes to the printer too, without opening the drawer.
  await page
    .getByRole("dialog", { name: /^Receipt/ })
    .getByRole("button", { name: "Print", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __usb: number[][] }).__usb.length))
    .toBe(3);
  const again = await page.evaluate(() => (window as unknown as { __usb: number[][] }).__usb[2]!);
  expect(bytesText(again)).not.toContain(bytesText([0x1b, 0x70, 0x00, 0x19, 0xfa]));
});

test("pay by phone: the JazzCash QR completes the sale, the customer screen follows", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  // A rupee store with JazzCash connected (the platform team can open stores).
  const api = await pwRequest.newContext();
  const login = await api.post(`${ADMIN}/api/v1/auth/login`, {
    data: { email: "platform@cartforge.test", password: "CartForge!dev1" },
  });
  expect(login.ok()).toBe(true);
  const me = (await login.json()).data as { id: string; name: string };
  const csrf = (await api.storageState()).cookies.find((c) => c.name === "cf_csrf")!.value;
  const created = await api.post(`${ADMIN}/api/v1/stores`, {
    headers: { "X-CSRF-Token": csrf },
    data: { store_name: `QR shop ${RUN}`, currency: "PKR" },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const storeId = (await created.json()).data.store_id as string;
  const call = async (
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    data?: object,
  ) => {
    const res = await api[method](`${ADMIN}/api/v1${path}`, {
      headers: { "X-Store-Id": storeId, "X-CSRF-Token": csrf },
      data,
    });
    expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBe(true);
    return res.status() === 204 ? null : (await res.json()).data;
  };
  await call("put", "/payments/accounts/jazzcash", {
    mode: "test",
    enabled: true,
    credentials: { merchant_id: "MC1", password: "pw", integrity_salt: SALT },
  });
  const SKU = `QR-${RUN}`;
  const CODE = `Q${RUN.slice(-5).toUpperCase()}`;
  const { shop } = await setupShop(call, me.id, RUN, {
    title: `Shawl ${RUN}`,
    sku: SKU,
    price_minor: 2500,
    stock: 5,
    code: CODE,
  });
  await pairAndOpen(page, call, shop.id, CODE, "1000", { name: me.name, pin: PIN });

  // The customer screen, in a second window on the same device.
  const display = await context.newPage();
  await display.goto(`${ADMIN}/pos/display`);
  await sell(page, SKU, 2);
  const total = await page.getByRole("button", { name: /^Charge/ }).textContent();
  await expect(display.getByTestId("display-total")).toHaveText(total!.replace(/^Charge\s*/, ""));

  await page.getByRole("button", { name: /^Charge/ }).click();
  const charge = page.getByRole("dialog", { name: /^Charge/ });
  await charge.getByRole("button", { name: "Wallet / Raast" }).click();
  await charge.getByRole("button", { name: "JazzCash QR" }).click();
  const qr = charge.getByRole("img", { name: "QR code to pay with JazzCash" });
  await expect(qr).toBeVisible();
  await expect(display.getByRole("img", { name: "QR code to pay with JazzCash" })).toBeVisible();
  const payUrl = (await qr.getAttribute("data-qr"))!;
  expect(payUrl).toMatch(/\/api\/v1\/pos\/pay\/[0-9a-f-]+\?k=/);

  // The customer's phone: open the QR, pay on JazzCash, come back signed.
  const phone = await pwRequest.newContext();
  const pageHtml = await (await phone.get(payUrl)).text();
  const fields = Object.fromEntries(
    [...pageHtml.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [
      m[1]!,
      m[2]!,
    ]),
  );
  expect(Number(fields.pp_Amount)).toBeGreaterThanOrEqual(500000);
  const back: Record<string, string> = {
    pp_TxnRefNo: fields.pp_TxnRefNo!,
    pp_Amount: fields.pp_Amount!,
    pp_TxnCurrency: "PKR",
    pp_ResponseCode: "000",
    pp_ResponseMessage: "Thank you",
    pp_RetreivalReferenceNo: `RR${RUN}`,
  };
  back.pp_SecureHash = jazzcashHash(back);
  const returned = await phone.post(fields.pp_ReturnURL!, { form: back });
  expect(await returned.text()).toContain("paid to");

  // Nobody types anything: the register sees it and completes the sale.
  const receipt = page.getByRole("dialog", { name: /^Receipt/ });
  await expect(receipt).toBeVisible({ timeout: 15_000 });
  await expect(receipt.getByText(`Wallet / Raast RR${RUN}`)).toBeVisible();
  await expect(display.getByText("Thank you!")).toBeVisible();
  await receipt.getByRole("button", { name: "New sale" }).click();
  await expect(page.getByTestId("pending")).toHaveText("All synced", { timeout: 20_000 });
  await expect(display.getByText("Welcome")).toBeVisible();
  const flags = await call("get", "/pos/flags");
  expect(flags.filter((f: { kind: string }) => f.kind === "pay_unverified")).toHaveLength(0);
  await phone.dispose();
  await api.dispose();
});
