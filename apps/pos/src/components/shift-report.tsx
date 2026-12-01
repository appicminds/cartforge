"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import type { PosTenderKind } from "@cartforge/types";
import { Button, Card, CardBody } from "@cartforge/ui";
import { moneyFor, type Money } from "@/lib/money";
import type { ShiftReport } from "@/lib/register";
import { useRegister } from "@/lib/use-register";
import { printNow } from "./receipt";

const TENDER_LABEL: Record<PosTenderKind, string> = {
  cash: "Cash",
  card: "Card",
  wallet: "Wallet / Raast",
};

/** After closing a shift: the report on screen, to print and keep with the cash. */
export function ShiftClosedScreen() {
  const { register, state } = useRegister();
  const report = state.report!;
  const m = moneyFor(state.device!.bootstrap.store);
  const [print, setPrint] = useState(false);
  useEffect(() => {
    if (!print) return;
    const id = requestAnimationFrame(() => {
      printNow();
      setPrint(false);
    });
    return () => cancelAnimationFrame(id);
  }, [print]);
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Card className="no-print w-full max-w-md">
        <CardBody>
          <h1 className="mb-3 text-xl font-semibold">Shift closed</h1>
          <div className="rounded-lg bg-white p-2 text-black">
            <ShiftReportView report={report} m={m} />
          </div>
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" className="h-12 flex-1" onClick={() => setPrint(true)}>
              <Printer aria-hidden /> Print report
            </Button>
            <Button className="h-12 flex-1" onClick={() => register.dismissReport()}>
              Done
            </Button>
          </div>
        </CardBody>
      </Card>
      <div className="print-only">{print && <ShiftReportView report={report} m={m} />}</div>
    </main>
  );
}

/** End-of-shift ("Z") report: sales by payment method and the cash count. */
export function ShiftReportView({ report, m }: { report: ShiftReport; m: Money }) {
  const rows: [string, number][] = [
    ["Opening float", report.shift.opening_float_minor],
    ["Cash sales", report.by_tender.cash],
    ["Cash refunds", -report.refunds.cash],
    ["Cash in", report.cash_in_minor],
    ["Cash out", -report.cash_out_minor],
    ["Expected cash", report.expected_cash_minor],
    ["Counted cash", report.counted_cash_minor],
    ["Difference", report.difference_minor],
  ];
  return (
    <div
      className="receipt mx-auto w-[72mm] font-mono text-[11px] leading-snug"
      data-testid="shift-report"
    >
      <p className="text-center text-sm font-bold">Shift report</p>
      <p>Opened {new Date(report.shift.opened_at).toLocaleString()}</p>
      <p>Closed {new Date(report.closed_at).toLocaleString()}</p>
      <hr className="my-1 border-dashed border-current" />
      <p className="flex justify-between">
        <span>Sales ({report.sales_count})</span>
        <span>{m.format(report.gross_minor)}</span>
      </p>
      {(Object.keys(report.by_tender) as PosTenderKind[]).map((k) => (
        <p key={k} className="flex justify-between">
          <span> {TENDER_LABEL[k]}</span>
          <span>{m.format(report.by_tender[k])}</span>
        </p>
      ))}
      <hr className="my-1 border-dashed border-current" />
      {rows.map(([k, v]) => (
        <p key={k} className={`flex justify-between ${k === "Difference" ? "font-bold" : ""}`}>
          <span>{k}</span>
          <span>{m.format(v)}</span>
        </p>
      ))}
    </div>
  );
}
