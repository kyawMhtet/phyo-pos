"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/money";
import { PAYMENT_METHODS, paymentMethodLabels, type PaymentMethod } from "@/lib/orders";
import { returnLineValue, settleReturn } from "@/lib/returns";
import { fill } from "@/lib/text";
import type { Dictionary } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Hint, Input, Label, NumberInput } from "@/components/ui/input";
import { Chips } from "@/components/ui/segmented";
import { Stepper } from "@/components/ui/stepper";
import { useSubmit } from "@/components/ui/use-submit";
import { createReturn } from "../actions";

export type ReturnableLine = {
  id: number;
  name: string;
  detail: string;
  unitPrice: number;
  sold: number;
  left: number;
  unitsPerPack: number;
  stockUnit: string;
};

export type ReturnBill = {
  itemsSubtotal: number;
  discount: number;
  owing: number;
  maxAmount: number;
  paymentMethod: PaymentMethod;
};

// Can the returned bags go back on the shelf: all of them, some (an opened pack), or
// none (used).
type Restock = "all" | "some" | "none";
type LineState = { packs: number; restock: Restock; someUnits: number | null };

export function ReturnForm({
  orderId,
  lines,
  bill,
  dict,
  onDone,
}: {
  orderId: number;
  lines: ReturnableLine[];
  bill: ReturnBill;
  dict: Dictionary;
  onDone: () => void;
}) {
  const t = dict.returns;
  const [state, setState] = useState<Record<number, LineState>>({});
  const [editedAmount, setEditedAmount] = useState<number | null | undefined>(undefined);
  const [method, setMethod] = useState<PaymentMethod>(bill.paymentMethod);
  const [note, setNote] = useState("");
  const { pending, submit } = useSubmit(dict.common.errorGeneric);

  const lineState = (id: number): LineState =>
    state[id] ?? { packs: 0, restock: "all", someUnits: null };
  const update = (id: number, patch: Partial<LineState>) =>
    setState((prev) => ({ ...prev, [id]: { ...lineState(id), ...patch } }));

  const chosen = lines
    .map((line) => ({ line, ...lineState(line.id) }))
    .filter((entry) => entry.packs > 0)
    .map((entry) => {
      const max = entry.packs * entry.line.unitsPerPack;
      const units =
        entry.restock === "all"
          ? max
          : entry.restock === "none"
            ? 0
            : (entry.someUnits ?? 0);
      return { ...entry, max, units, tooMany: units > max };
    });

  const suggested = Math.min(
    chosen.reduce((sum, entry) => sum + returnLineValue(entry.line, bill, entry.packs), 0),
    bill.maxAmount
  );
  const edited = editedAmount !== undefined;
  const amount = edited ? (editedAmount ?? 0) : suggested;
  const amountTooMuch = amount > bill.maxAmount;
  const { offOwing, refund } = settleReturn(amount, bill.owing);
  const invalid = chosen.length === 0 || amountTooMuch || chosen.some((entry) => entry.tooMany);

  function save() {
    submit(
      () =>
        createReturn(orderId, {
          lines: chosen.map((entry) => ({
            orderItemId: entry.line.id,
            quantity: entry.packs,
            restockedUnits: entry.units,
          })),
          amount,
          refundMethod: method,
          note,
        }),
      onDone
    );
  }

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="font-semibold">{t.step1}</h3>
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
          {lines.map((line) => {
            const current = lineState(line.id);
            const max = current.packs * line.unitsPerPack;
            const returnedBefore = line.sold - line.left;
            return (
              <li key={line.id} className={`space-y-3 p-3 ${current.packs > 0 ? "bg-accent/5" : ""}`}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{line.name}</p>
                    <p className="money text-sm text-muted">
                      {[
                        line.detail,
                        fill(t.soldCount, { n: line.sold }),
                        returnedBefore > 0 ? fill(t.returnedBefore, { n: returnedBefore }) : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <Stepper
                    value={current.packs}
                    min={0}
                    max={line.left}
                    onChange={(packs) => update(line.id, { packs })}
                    label={`${t.packsBack}: ${line.name}`}
                    decreaseLabel={dict.sell.decrease}
                    increaseLabel={dict.sell.increase}
                  />
                </div>

                {current.packs > 0 && (
                  <div className="space-y-2 rounded-xl bg-surface p-3 ring-1 ring-border">
                    <p className="text-sm font-medium">{t.sellAgain}</p>
                    <Chips<Restock>
                      value={current.restock}
                      onChange={(restock) => update(line.id, { restock })}
                      options={[
                        {
                          value: "all",
                          label: fill(t.restockAll, { n: formatMoney(max), unit: line.stockUnit }),
                        },
                        { value: "some", label: t.restockSome },
                        { value: "none", label: t.restockNone },
                      ]}
                    />
                    {current.restock === "some" && (
                      <div>
                        <Label htmlFor={`units-${line.id}`}>
                          {fill(t.unitsBack, { unit: line.stockUnit, max: formatMoney(max) })}
                        </Label>
                        <NumberInput
                          id={`units-${line.id}`}
                          value={current.someUnits}
                          error={
                            (current.someUnits ?? 0) > max
                              ? fill(t.errorUnitsMax, { max: formatMoney(max), unit: line.stockUnit })
                              : undefined
                          }
                          onValueChange={(someUnits) => update(line.id, { someUnits })}
                        />
                      </div>
                    )}
                    <Hint className="mt-0">
                      {current.restock === "none"
                        ? t.restockNoneHint
                        : current.restock === "some"
                          ? t.restockSomeHint
                          : t.restockAllHint}
                    </Hint>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {chosen.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-semibold">{t.step2}</h3>
          <div>
            <Label htmlFor="return-amount">{t.worth}</Label>
            <NumberInput
              id="return-amount"
              value={edited ? editedAmount : suggested}
              error={
                amountTooMuch
                  ? `${dict.returns.errorAmountTooMuch} (${formatMoney(bill.maxAmount)})`
                  : undefined
              }
              onValueChange={(value) => setEditedAmount(value)}
            />
            <Hint>
              {edited && amount !== suggested ? (
                <button
                  type="button"
                  className="cursor-pointer font-medium text-accent underline-offset-2 hover:underline"
                  onClick={() => setEditedAmount(undefined)}
                >
                  {fill(t.useSuggested, { amount: formatMoney(suggested) })}
                </button>
              ) : (
                t.worthHint
              )}
            </Hint>
          </div>

          <div className="receipt space-y-1.5 bg-surface p-4 text-sm">
            {bill.owing > 0 && (
              <div className="flex justify-between text-muted">
                <span>{fill(t.offOwing, { owing: formatMoney(bill.owing) })}</span>
                <span className="money">-{formatMoney(offOwing)}</span>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{t.giveBack}</span>
              <span
                className={`money font-display text-2xl font-semibold tracking-tight ${refund > 0 ? "text-accent" : ""}`}
              >
                {formatMoney(refund)}
              </span>
            </div>
            {refund === 0 && <p className="text-xs text-muted">{t.nothingToGiveBack}</p>}
          </div>

          {refund > 0 && (
            <div>
              <Label>{t.giveBackBy}</Label>
              <Chips
                value={method}
                onChange={setMethod}
                options={PAYMENT_METHODS.map((value) => ({
                  value,
                  label: paymentMethodLabels(dict)[value],
                }))}
              />
            </div>
          )}

          <div>
            <Label htmlFor="return-note">
              {t.reason} ({dict.common.optional})
            </Label>
            <Input
              id="return-note"
              value={note}
              placeholder={t.reasonPlaceholder}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </section>
      )}

      <div className="space-y-2">
        <Button size="lg" className="w-full" disabled={pending || invalid} onClick={save}>
          {pending
            ? dict.orders.saving
            : refund > 0
              ? fill(t.saveAndGiveBack, { amount: formatMoney(refund) })
              : t.save}
        </Button>
        <Hint className="text-center">{chosen.length === 0 ? t.pickFirst : t.swapHint}</Hint>
      </div>
    </div>
  );
}
