"use client";

import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Alert, Button, Dialog, IconButton } from "@cartforge/ui";

/** What the browser's built-in barcode reader looks like (Chrome on Android, ChromeOS, Mac). */
interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type DetectorClass = new (o: { formats: string[] }) => Detector;

const FORMATS = ["code_128", "ean_13", "ean_8", "upc_a", "upc_e", "code_39", "qr_code"];

/**
 * Scan with the device's camera (POS-4), for phones and tablets with no scanner. Uses the
 * browser's barcode reader where there is one, otherwise a bundled reader (iPhone, iPad).
 */
export function CameraScanDialog({
  open,
  onClose,
  onScan,
}: {
  open: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(onScan);
  done.current = onScan;

  useEffect(() => {
    if (!open) return;
    setError(null);
    let stop = false;
    let stream: MediaStream | null = null;
    let fallback: { stop(): void } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const found = (code: string) => {
      if (stop || !code) return;
      stop = true;
      navigator.vibrate?.(60);
      done.current(code.trim());
    };

    (async () => {
      const Native = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
      if (Native) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
            audio: false,
          });
        } catch {
          return setError("Allow the camera for this site to scan barcodes.");
        }
        if (stop || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play().catch(() => undefined);
        const detector = new Native({ formats: FORMATS });
        const tick = async () => {
          if (stop || !video.current) return;
          try {
            const [hit] = await detector.detect(video.current);
            if (hit?.rawValue) return found(hit.rawValue);
          } catch {
            /* frame not ready yet */
          }
          timer = setTimeout(() => void tick(), 150);
        };
        void tick();
        return;
      }
      // No built-in reader: load one only now, so the register stays light.
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (stop || !video.current) return;
        const reader = new BrowserMultiFormatReader();
        fallback = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } }, audio: false },
          video.current,
          (result) => result && found(result.getText()),
        );
        if (stop) fallback.stop();
      } catch {
        setError("Allow the camera for this site to scan barcodes.");
      }
    })();

    return () => {
      stop = true;
      clearTimeout(timer);
      fallback?.stop();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Scan with the camera"
      description="Hold the barcode inside the frame. It adds by itself."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="relative overflow-hidden rounded-lg bg-black">
          <video
            ref={video}
            muted
            playsInline
            aria-label="Camera"
            className="aspect-[4/3] w-full object-cover"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-lg border-2 border-white/80"
          />
        </div>
        {error && <Alert tone="warning" title={error} />}
      </div>
    </Dialog>
  );
}

/** The camera button next to a search box. */
export function CameraButton({
  onClick,
  label = "Scan with the camera",
}: {
  onClick: () => void;
  label?: string;
}) {
  return <IconButton label={label} icon={<Camera aria-hidden />} onClick={onClick} />;
}
