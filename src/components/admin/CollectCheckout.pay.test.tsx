import React, { type ComponentProps } from "react";
import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CustomerBillItems, PayStep } from "./CollectCheckout";
import { buildPreviewCollectContext } from "@/lib/charges/preview";
import { quoteReferralApplication } from "@/lib/referrals/eligible";

Object.assign(globalThis, { React });

it("presents only final grooming prices and includes assessed DeMatting in the bill", () => {
  const input = props("service");
  const html = renderToStaticMarkup(<PayStep {...input} lineItems={[
    { id: "v", label: "Valentino Full Groom", amount: 200, listAmount: 180 },
    { id: "s", label: "Stella Full Groom", amount: 200, listAmount: 180 },
    { id: "d", label: "Gentle DeMatting", amount: 25, catalogId: "dematting-brush-out" },
  ]} subtotal={425} total={425} />);
  assert.doesNotMatch(html, /\$180\.00|line-through/);
  assert.equal((html.match(/\$200\.00/g) ?? []).length, 2);
  assert.match(html, /Gentle DeMatting/);
  assert.match(html, /\$25\.00/);
  assert.match(html, /\$425\.00/);
});

function props(kind: "service" | "no_show"): ComponentProps<typeof PayStep> {
  const context = buildPreviewCollectContext();
  const noop = () => {};
  return {
    kind, context, lineItems: context.lineItems, subtotal: 140,
    tipMode: null, customTip: "", tipAmount: 0, total: 140,
    referralQuote: quoteReferralApplication({lineItems: context.lineItems, tipAmount: 0,
      availableCreditCents: 1000, mode: "none", applyNewClientDiscount: false}),
    referralMode: "none", referralCustom: "", referralCode: "", referralCodeStatus: "idle",
    referralCodeMessage: null, methods: context.methods, selectedMethodId: "preview-card",
    useNewCard: false, useCash: false, useZelle: false, busy: false,
    clientSecret: null, chargeId: null,
    onTipMode: noop, onCustomTip: noop, onReferralMode: noop, onReferralCustom: noop,
    onReferralCodeChange: noop, onApplyReferralCode: noop, onSelectMethod: noop,
    onUseNewCard: noop, onUseCash: noop, onUseZelle: noop, onBack: noop,
    onPay: async () => {}, onPaid: noop, onError: noop, onBusy: noop,
  };
}

it("preserves the current service checkout, referral controls and payment selector", () => {
  const html = renderToStaticMarkup(<PayStep {...props("service")} />);
  assert.match(html, /Would you like to leave a gratitude\?/);
  assert.match(html, /Discounts and referral/);
  assert.match(html, /aria-label="Payment method"/);
  assert.doesNotMatch(html, /Choose a saved card|Use the card on file|Change payment method/);
  const options = html.match(/<div role="group" aria-label="Payment method"[\s\S]*?<\/div>/)?.[0] ?? "";
  const labels = [...options.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)]
    .map((match) => match[1].replace(/<[^>]*>/g, "").trim());
  assert.equal(labels[0], "Cash");
  assert.equal(labels[1], "Zelle");
  assert.match(labels[2], /Visa|Mastercard|Amex|Discover|Card/i);
  assert.match(html, /Use a different card/);
});

it("keeps no-show fees fixed and the unknown payment blocked after the merge", () => {
  const html = renderToStaticMarkup(<PayStep {...props("no_show")}
    paymentNotice="This payment needs a manual check." paymentBlocked onCheckPayment={() => {}} />);
  assert.match(html, /confirmed no-show fee/);
  assert.doesNotMatch(html, /Would you like to leave a gratitude\?|Discounts and referral|Use a different card/);
  assert.match(html, /Check payment status/);
  assert.match(html, /manual check/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Pay \$140/);
});

it("shows the selected cash, Zelle, or saved card without expanding a selector", () => {
  for (const selected of ["cash", "zelle", "card"] as const) {
    const html = renderToStaticMarkup(<PayStep {...props("service")} useCash={selected === "cash"} useZelle={selected === "zelle"} />);
    const options = html.match(/<div role="group" aria-label="Payment method"[\s\S]*?<\/div>/)?.[0] ?? "";
    const labels = [...options.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)];
    const selectedIndex = selected === "cash" ? 0 : selected === "zelle" ? 1 : 2;
    labels.forEach((label, index) => assert.equal(/checked=""/.test(label[1]), index === selectedIndex));
    assert.equal(html.includes('aria-label="Zelle transfer instructions"'), selected === "zelle");
  }
});

it("keeps cash and Zelle visible when no saved card exists", () => {
  const html = renderToStaticMarkup(<PayStep {...props("service")} methods={[]} selectedMethodId={null} />);
  assert.match(html, /Payment method[\s\S]*Cash[\s\S]*Zelle[\s\S]*Use a different card/);
});

it("requires new cards to be saved and quoted before the customer can confirm payment", () => {
  const input = props("service");
  const context = { ...input.context, activeSurchargeBasisPoints: 300 };
  const setup = renderToStaticMarkup(<PayStep {...input} context={context}
    useNewCard selectedMethodId={null} />);
  assert.match(setup, /including any credit card surcharge, before paying/);
  assert.match(setup, /Save a different card/);
  assert.doesNotMatch(setup, />Pay \$140\.00<|>Pay now</);
  const checking = renderToStaticMarkup(<PayStep {...input} context={context}
    paymentBlocked surchargeQuoteMessage="Checking card surcharge…" />);
  assert.match(checking, /<button[^>]*disabled=""[^>]*>Pay \$140\.00/);
});


it("presents the two-dog bill in the requested order with the final total", () => {
  const input = props("service");
  const lineItems = [
    {id:"s1", appointmentId:"stella", petName:"Stella", label:"Stella — The Atelier Full Groom", amount:200, listAmount:180},
    {id:"v1", appointmentId:"valentino", petName:"Valentino", label:"Valentino — The Atelier Full Groom", amount:200, listAmount:180},
    {id:"s2", appointmentId:"stella", petName:"Stella", label:"Stella — Gentle DeMatting", amount:25},
    {id:"v2", appointmentId:"valentino", petName:"Valentino", label:"Valentino — Gentle care", amount:40},
  ];
  const context = {...input.context, visit: {id:"visit", customerName:"Taylor Owner", serviceDate:"2026-10-28", arrivalLabel:"10:00 AM", servicedDogCount:2, blockedMessage:null, paymentStatus:"unpaid" as const}};
  const html = renderToStaticMarkup(<PayStep {...input} context={context} lineItems={lineItems} subtotal={465} total={465} />);
  const text = html.replace(/<[^>]*>/g, " ");
  assert.match(text, /Taylor Owner/);
  assert.doesNotMatch(text, /Oct 28 · 10:00 AM/);
  assert.match(text, /Stella.*The Atelier Full Groom.*\$200\.00.*Gentle DeMatting.*\$25\.00.*Valentino.*The Atelier Full Groom.*\$200\.00.*Gentle care.*\$40\.00/);
  assert.doesNotMatch(html, /\$180\.00|line-through|Subtotal|2 dogs/);
  assert.match(text, /Would you like to leave a gratitude\?.*\$0\.00/);
  assert.match(text, /15%.*18%.*20%.*Custom.*Discounts and referral.*Payment.*Cash.*Zelle.*Total to pay.*\$465\.00.*Pay \$465\.00.*Back to review/);
});

it("keeps same-name dogs separate and visit charges unassigned", () => {
  const html = renderToStaticMarkup(<CustomerBillItems lineItems={[
    {id:"a", appointmentId:"a", petName:"Bella", label:"Bella — Full Groom", amount:100},
    {id:"b", appointmentId:"b", petName:"Bella", label:"Bella — Bath", amount:80},
    {id:"t", label:"Travel fee", amount:15, catalogId:"travel-fee"},
    {id:"c", label:"Additional care", amount:10},
  ]} />);
  assert.equal((html.match(/aria-label="Bella"/g) ?? []).length, 2);
  assert.match(html, /Travel fee/); assert.match(html, /Additional care/);
  assert.equal((html.match(/aria-label="Visit charges"/g) ?? []).length, 2);
});

it("shows the processing fee as a visit charge", () => {
  const html = renderToStaticMarkup(<CustomerBillItems lineItems={[{
    id: "fee", catalogId: "credit-card-processing-fee", label: "Fee", amount: 4.5,
  }]} fallbackPetName="Pup" />);
  assert.ok(html.includes("Credit Card Surcharge"));
  assert.ok(html.includes("$4.50"));
  assert.ok(!html.includes("Pup"));
});

it("only shows the right-side surcharge notice on the eligible simulated credit card", () => {
  const input = props("service");
  const html = renderToStaticMarkup(<PayStep {...input} />);
  assert.equal((html.match(/Credit Card Surcharge Applies/g) ?? []).length, 1);
  assert.match(html, /Visa[^<]*<\/span><span class="ml-auto shrink-0 max-w-\[50%\] text-right">Credit Card Surcharge Applies/);
  const live = renderToStaticMarkup(<PayStep {...input} context={{ ...input.context, previewSurchargeBasisPoints: undefined }} />);
  assert.doesNotMatch(live, /Credit Card Surcharge Applies/);
});
