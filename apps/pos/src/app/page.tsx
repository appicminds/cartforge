"use client";

import { OpenShiftScreen, LockScreen, PairScreen, RevokedScreen } from "@/components/start-screens";
import { SellScreen } from "@/components/sell-screen";
import { ShiftClosedScreen } from "@/components/shift-report";
import { StatusBar } from "@/components/status-bar";
import { RegisterProvider, useRegister } from "@/lib/use-register";

/**
 * ShopsYard POS (docs/POS.md). Opens from the device's own storage, so every screen
 * works without a connection once the device is paired.
 */
export default function RegisterApp() {
  return (
    <RegisterProvider>
      <Screens />
    </RegisterProvider>
  );
}

function Screens() {
  const { state } = useRegister();
  if (state.status === "loading") return null;
  if (state.status === "ready" && state.staff && state.shift) return <SellScreen />;
  return (
    <div className="flex min-h-dvh flex-col">
      <StatusBar />
      {state.report ? (
        <ShiftClosedScreen />
      ) : state.status === "unpaired" ? (
        <PairScreen />
      ) : state.status === "revoked" ? (
        <RevokedScreen />
      ) : !state.staff ? (
        <LockScreen />
      ) : (
        <OpenShiftScreen />
      )}
    </div>
  );
}
