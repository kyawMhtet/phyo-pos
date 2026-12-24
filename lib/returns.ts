// Return maths shared by the return sheet and the server action, so the amount the
// screen suggests is the amount the server checks against.

type SoldLine = { unitPrice: number };
type SoldOrder = { itemsSubtotal: number; discount: number };

// What `packs` of a line are worth at the price they were sold for, with the order's
// discount shared out across its items.
export function returnLineValue(line: SoldLine, order: SoldOrder, packs: number): number {
  const gross = line.unitPrice * packs;
  if (order.itemsSubtotal <= 0 || order.discount <= 0) return gross;
  return Math.round((gross * (order.itemsSubtotal - order.discount)) / order.itemsSubtotal);
}

// Splits a whole amount across lines in proportion to their weights. The shares
// always add up to exactly `amount`.
export function splitAmount(amount: number, weights: number[]): number[] {
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (weights.length === 0) return [];
  if (totalWeight <= 0) return weights.map((_, index) => (index === 0 ? amount : 0));

  const shares = weights.map((weight) => Math.floor((amount * weight) / totalWeight));
  shares[shares.length - 1] += amount - shares.reduce((sum, share) => sum + share, 0);
  return shares;
}

// How a return's worth is settled: first against what the customer still owes, and
// whatever is left is money handed back.
export function settleReturn(amount: number, owing: number) {
  const offOwing = Math.min(amount, Math.max(owing, 0));
  return { offOwing, refund: amount - offOwing };
}
