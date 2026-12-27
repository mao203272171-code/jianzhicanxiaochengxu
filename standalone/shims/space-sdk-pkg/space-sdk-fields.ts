// Standalone shim for `@hatch/space-sdk/fields` (Bun macro).
//
// In the Muse runtime, `actionFields<typeof Actions>()` expands at build
// time into per-action form-field props (name/autocomplete hints) derived
// from each action's request schema. Standalone mode only needs the props
// the client actually spreads onto inputs; every input is React-controlled
// with its own id/aria-label/inputMode, so a `name` prop per used field is
// enough. Keep this map in sync if the client starts spreading new fields
// (grep `FIELDS.` in client/src/App.tsx).
const field = (name: string) => ({ name });

export function actionFields<T = unknown>() {
  return {
    addTrade: {
      name: field("name"),
      price: field("price"),
      quantity: field("quantity"),
      fee: field("fee"),
      strategy: field("strategy"),
      reason: field("reason"),
    },
    addReview: { title: field("title"), content: field("content") },
    addDividend: { amount: field("amount"), note: field("note") },
    saveSymbolProfile: {
      whatBuy: field("whatBuy"),
      whyBuy: field("whyBuy"),
      howEarn: field("howEarn"),
      growthNote: field("growthNote"),
      note: field("note"),
    },
    setCycleTag: { tag: field("tag") },
  } as Record<string, Record<string, { name: string }>> & T;
}
