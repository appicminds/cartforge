/**
 * Receipt printer on this device (POS-4). "browser" prints through the print dialog (any
 * printer the computer knows); "usb" and "bluetooth" send ESC/POS straight to a thermal
 * printer with no dialog, and can open the cash drawer plugged into it.
 *
 * WebUSB and Web Bluetooth work in Chrome and Edge (Windows, Mac, Android, ChromeOS), not
 * in Safari or Firefox: those use "browser".
 */

export type PrinterKind = "browser" | "usb" | "bluetooth";

export interface PrinterSettings {
  kind: PrinterKind;
  /** Characters per line: 48 for 80 mm paper, 32 for 58 mm. */
  columns: 32 | 42 | 48;
  /** Open the drawer after every sale with cash. */
  drawer_on_cash: boolean;
  /** The printer picked last time (to find it again without asking). */
  usb?: { vendorId: number; productId: number; serial?: string; name: string };
  bluetooth?: { id: string; name: string };
}

const KEY = "cartforge-pos-printer";
export const DEFAULT_PRINTER: PrinterSettings = {
  kind: "browser",
  columns: 48,
  drawer_on_cash: true,
};

export function loadPrinter(): PrinterSettings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw
      ? { ...DEFAULT_PRINTER, ...(JSON.parse(raw) as Partial<PrinterSettings>) }
      : DEFAULT_PRINTER;
  } catch {
    return DEFAULT_PRINTER;
  }
}

export function savePrinter(s: PrinterSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private window: settings last for this visit */
  }
}

// ───────────── Minimal WebUSB / Web Bluetooth shapes ─────────────

interface UsbEndpoint {
  endpointNumber: number;
  direction: "in" | "out";
  type: "bulk" | "interrupt" | "isochronous";
}
interface UsbInterface {
  interfaceNumber: number;
  alternate: { endpoints: UsbEndpoint[] };
  claimed?: boolean;
}
interface UsbDevice {
  vendorId: number;
  productId: number;
  serialNumber?: string;
  productName?: string;
  opened: boolean;
  configuration: { interfaces: UsbInterface[] } | null;
  open(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  transferOut(endpoint: number, data: Uint8Array): Promise<{ status: string }>;
}
interface Usb {
  requestDevice(o: { filters: object[] }): Promise<UsbDevice>;
  getDevices(): Promise<UsbDevice[]>;
}
interface BtCharacteristic {
  uuid: string;
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValueWithoutResponse?(v: Uint8Array): Promise<void>;
  writeValue(v: Uint8Array): Promise<void>;
}
interface BtDevice {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect(): Promise<{
      getPrimaryServices(): Promise<{ getCharacteristics(): Promise<BtCharacteristic[]> }[]>;
    }>;
  };
}
interface Bluetooth {
  requestDevice(o: object): Promise<BtDevice>;
  getDevices?(): Promise<BtDevice[]>;
}

const nav = () =>
  (typeof navigator === "undefined" ? {} : navigator) as { usb?: Usb; bluetooth?: Bluetooth };

export const supports = {
  usb: () => Boolean(nav().usb),
  bluetooth: () => Boolean(nav().bluetooth),
};

/** Services thermal printers commonly expose for raw ESC/POS over Bluetooth LE. */
const BT_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
];

export class PrinterError extends Error {}

let usbDevice: UsbDevice | null = null;
let btChar: BtCharacteristic | null = null;

async function usbOut(dev: UsbDevice): Promise<number> {
  if (!dev.opened) await dev.open();
  if (!dev.configuration) await dev.selectConfiguration(1);
  for (const i of dev.configuration?.interfaces ?? []) {
    const ep = i.alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
    if (!ep) continue;
    if (!i.claimed) await dev.claimInterface(i.interfaceNumber);
    return ep.endpointNumber;
  }
  throw new PrinterError("This USB device doesn't take print jobs. Pick the receipt printer.");
}

/** Asks the cashier to pick a printer (must run from a tap). */
export async function pickPrinter(
  kind: "usb" | "bluetooth",
): Promise<PrinterSettings[typeof kind]> {
  if (kind === "usb") {
    const usb = nav().usb;
    if (!usb) throw new PrinterError("This browser can't reach USB printers. Use Chrome or Edge.");
    const dev = await usb.requestDevice({ filters: [] });
    await usbOut(dev);
    usbDevice = dev;
    return {
      vendorId: dev.vendorId,
      productId: dev.productId,
      serial: dev.serialNumber,
      name: dev.productName ?? "USB printer",
    };
  }
  const bt = nav().bluetooth;
  if (!bt) throw new PrinterError("This browser can't reach Bluetooth printers. Use Chrome.");
  const dev = await bt.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES });
  btChar = await btWritable(dev);
  return { id: dev.id, name: dev.name ?? "Bluetooth printer" };
}

async function btWritable(dev: BtDevice): Promise<BtCharacteristic> {
  const server = await dev.gatt?.connect();
  if (!server) throw new PrinterError("Couldn't connect to the Bluetooth printer.");
  for (const svc of await server.getPrimaryServices())
    for (const c of await svc.getCharacteristics())
      if (c.properties.write || c.properties.writeWithoutResponse) return c;
  throw new PrinterError("This Bluetooth device doesn't take print jobs.");
}

async function findUsb(s: PrinterSettings): Promise<UsbDevice> {
  if (usbDevice) return usbDevice;
  const want = s.usb;
  const found = want
    ? (await nav().usb?.getDevices())?.find(
        (d) =>
          d.vendorId === want.vendorId &&
          d.productId === want.productId &&
          (!want.serial || d.serialNumber === want.serial),
      )
    : undefined;
  if (!found) throw new PrinterError("The USB printer isn't connected. Check its cable and power.");
  usbDevice = found;
  return found;
}

async function findBt(s: PrinterSettings): Promise<BtCharacteristic> {
  if (btChar) return btChar;
  const dev = (await nav().bluetooth?.getDevices?.())?.find((d) => d.id === s.bluetooth?.id);
  if (!dev) throw new PrinterError("Reconnect the Bluetooth printer in Printer settings.");
  btChar = await btWritable(dev);
  return btChar;
}

/** Sends printer commands to the device's printer. Throws PrinterError with a reason. */
export async function sendToPrinter(s: PrinterSettings, data: Uint8Array): Promise<void> {
  try {
    if (s.kind === "usb") {
      const dev = await findUsb(s);
      const ep = await usbOut(dev);
      const r = await dev.transferOut(ep, data);
      if (r.status !== "ok") throw new PrinterError("The printer didn't take the receipt.");
      return;
    }
    if (s.kind === "bluetooth") {
      const c = await findBt(s);
      // Bluetooth LE takes small packets.
      for (let i = 0; i < data.length; i += 180) {
        const chunk = data.slice(i, i + 180);
        if (c.properties.writeWithoutResponse && c.writeValueWithoutResponse)
          await c.writeValueWithoutResponse(chunk);
        else await c.writeValue(chunk);
      }
      return;
    }
    throw new PrinterError("No receipt printer is connected.");
  } catch (err) {
    // Forget a device that went away, so the next try finds it afresh.
    usbDevice = null;
    btChar = null;
    if (err instanceof PrinterError) throw err;
    throw new PrinterError(
      `Couldn't print: ${err instanceof Error ? err.message : "the printer didn't answer"}.`,
    );
  }
}
