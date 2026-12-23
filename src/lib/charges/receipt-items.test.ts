import { checkoutFee, isReservedFee, quoteCreditCardFee, refundSurchargeQuote } from "./credit-card-fee";
import assert from "node:assert/strict";
import { it } from "node:test";
import { quoteReferralApplication } from "../referrals/eligible";
import { receiptItems } from "./receipt-items";
import { buildChargeReceiptCardHtml, buildChargeReceiptCardText } from "./receipt-email";
import { buildPreviewCollectContext } from "./preview";
import { allBookableServices } from "../services";
import { getServiceById, specialtyCareDisplayService } from "../service-page";
import { getServiceDisplayName } from "../service-display";
import type { AppointmentChargeRecord } from "./types";

const charge: AppointmentChargeRecord = {
  id: "charge", appointmentId: "appointment", kind: "service", status: "paid",
  lineItems: [
    { id: "base", label: "MILKSHAKE — The Atelier Groom", amount: 150, petName: "MILKSHAKE", catalogId: "visit-pet-service" },
    { id: "extra", label: "Gentle Care", amount: 25, listAmount: 30 },
    { id: "custom", label: "Custom care", amount: 10 },
    { id: "travel", label: "Travel fee", catalogId: "travel-fee", amount: 20 },
  ],
  subtotal: 205, total: 210, tipAmount: 10, refundedAmount: 0, paidAt: null, receiptChannel: null,
  billSnapshot: {
    version: 1, visitId: "visit", customerName: "Customer", serviceDate: "2026-10-22", arrivalLabel: "1 PM",
    pets: [{ appointmentId: "appointment", petName: "MILKSHAKE", serviceName: "The Atelier Groom", amount: 150 }],
    travelFee: 20, subtotal: 205, discount: 5, tip: 10, total: 210,
  },
};
it("renders every paid checkout item and preserves amounts without mutating the charge", () => {
  const before = JSON.stringify(charge);
  const rows = receiptItems(charge);
  assert.deepEqual(rows.map(r => r.label), ["The Atelier Groom", "Gentle Care", "Custom care", "Travel fee", "Discount", "Subtotal"]);
  assert.equal(rows[1].amount, 25);
  assert.equal(rows[1].listAmount, 30);
  const appointment = buildPreviewCollectContext().appointment;
  for (const output of [buildChargeReceiptCardHtml(appointment, charge), buildChargeReceiptCardText(appointment, charge)]) {
    assert.match(output, /Gentle Care/);
    assert.match(output, /\$25\.00/);
    assert.match(output, /Custom care/);
    assert.doesNotMatch(output, /MILKSHAKE —/);
    assert.equal((output.match(/Travel fee/g) ?? []).length, 1);
  }
  assert.equal(JSON.stringify(charge), before);
});
it("falls back to historical snapshot when line items are absent", () => {
  assert.deepEqual(receiptItems({ ...charge, lineItems: [] }).map(r => r.label), ["The Atelier Groom", "Travel fee", "Discount", "Subtotal"]);
  assert.equal(receiptItems({ ...charge, billSnapshot: null })[1].amount, 25);
});
it("uses public Services names for every current booking service with stable ids", () => {
  for (const service of allBookableServices()) {
    const publicService = specialtyCareDisplayService(getServiceById(service.id)!);
    assert.equal(getServiceDisplayName(service.id, "Old label"), publicService.name, service.id);
  }
  assert.equal(getServiceDisplayName("retired-custom-id", "Historical service"), "Historical service");
});

it("quotes only approved credit and itemizes the fee once on both receipts", () => {
  for (const type of ["debit", "unknown", "prepaid", undefined] as const) {
    assert.equal(quoteCreditCardFee(type, 15000, 300), null);
  }
  assert.equal(quoteCreditCardFee("credit", 15000, null), null);
  assert.equal(quoteCreditCardFee("credit", 15000, 289), null);
  const fee = quoteCreditCardFee("credit", 15000, 290);
  assert.ok(fee);
  assert.equal(fee.amount, 4.35);
  const paid = { ...charge, billSnapshot: null, lineItems: [charge.lineItems[0], fee], subtotal: 154.35, total: 154.35, tipAmount: 0 };
  const appointment = buildPreviewCollectContext().appointment;
  for (const output of [buildChargeReceiptCardHtml(appointment, paid), buildChargeReceiptCardText(appointment, paid)]) {
    assert.equal(output.split("Credit Card Surcharge").length, 2);
    assert.ok(output.includes("$4.35"));
  }
});

it("requires both approval and a sufficient Stripe limit and includes tips", () => {
  const input = { kind: "service", funding: "credit" as const, dueCents: 18000,
    approvedBasisPoints: 290, surcharge: { status: "available", maximum_amount: 522 } };
  const fee = checkoutFee(input);
  assert.ok(fee && isReservedFee(fee));
  assert.equal(fee.amount, 5.22);
  for (const funding of ["unknown", "debit", "prepaid", undefined] as const) {
    assert.equal(checkoutFee({ ...input, funding }), null);
  }
  for (const patch of [{kind:"no_show"}, {kind:"cancellation"}, {approvedBasisPoints:null},
    {surcharge:null}, {surcharge:{status:"unavailable",maximum_amount:500}},
    {surcharge:{status:"available",maximum_amount:521}}]) {
    assert.equal(checkoutFee({ ...input, ...patch }), null);
  }
});

it("supports configured rates and refuses disabled, excessive or unapproved fees", () => {
  assert.equal(quoteCreditCardFee("credit", 15000, 295, 300), null);
  assert.equal(quoteCreditCardFee("credit", 15000, 300, 0), null);
  assert.equal(quoteCreditCardFee("credit", 15000, 301, 301), null);
  assert.equal(quoteCreditCardFee("credit", 15000, 300, 250)?.amount, 3.75);
});

it("refunds original surcharges proportionally and exactly on the final refund", () => {
  const first = refundSurchargeQuote(10300, 300, 0, 6000);
  assert.deepEqual(first, { remainingPrincipal: 10000, principal: 6000, surcharge: 180, gross: 6180 });
  const second = refundSurchargeQuote(10300, 300, 6180, null);
  assert.deepEqual(second, { remainingPrincipal: 4000, principal: 4000, surcharge: 120, gross: 4120 });
  assert.equal(refundSurchargeQuote(10300, 300, 6180, 4001), null);
  assert.equal(refundSurchargeQuote(10300, 300, 0, null)?.gross, 10300);
  assert.equal(refundSurchargeQuote(10000, 0, 3000, null)?.gross, 7000);
});

it("assesses the entire card-payable bill including travel, extras and tips, after discounts", () => {
  const bill = { lineItems: [
    { id: "service", label: "Grooming", amount: 200, referralCategory: "eligible_service" as const },
    { id: "travel", label: "Travel Fee", amount: 20, referralCategory: "travel_fee" as const },
    { id: "extra", label: "Extra care", amount: 10, referralCategory: "other_ineligible" as const },
  ], tipAmount: 30, availableCreditCents: 2500, mode: "none" as const, applyNewClientDiscount: false };
  for (const [overrides, due, surcharge, total] of [
    [{}, 26000, 780, 26780],
    [{ applyNewClientDiscount: true }, 24000, 720, 24720],
    [{ mode: "full" as const }, 23500, 705, 24205],
  ] as const) {
    const quote = quoteReferralApplication({ ...bill, ...overrides });
    assert.equal(quote.dueCents, due);
    const fee = checkoutFee({ kind: "service", funding: "credit", dueCents: quote.dueCents,
      approvedBasisPoints: 300, rateBasisPoints: 300, surcharge: { status: "available", maximum_amount: surcharge } });
    assert.equal(Math.round((fee?.amount ?? 0) * 100), surcharge);
    assert.equal(quote.dueCents + surcharge, total);
    assert.equal(checkoutFee({ kind: "service", funding: "debit", dueCents: quote.dueCents,
      approvedBasisPoints: 300, rateBasisPoints: 300, surcharge: { status: "available", maximum_amount: surcharge } }), null);
  }
});

it("replaces legacy fee rows with one canonical surcharge calculated on the full payable bill", () => {
  const items = [
    { id: "care", label: "Gentle DeMatting", amount: 200 },
    { id: "fee", label: "  Credit Card Processing Fee  ", amount: 6.60 },
    { id: "extra", label: "Capri — Credit Card Processing Fee", petName: "Capri", amount: 6.60 },
  ];
  const quote = quoteReferralApplication({
    lineItems: items.filter(item => !isReservedFee(item)), tipAmount: 20,
    availableCreditCents: 0, mode: "none", applyNewClientDiscount: false,
  });
  const fee = checkoutFee({ kind: "service", funding: "credit", dueCents: quote.dueCents,
    approvedBasisPoints: 290, surcharge: { status: "available", maximum_amount: 660 } });
  assert.equal(quote.dueCents, 22000);
  assert.ok(fee);
  assert.equal(fee.amount, 6.38);
  assert.equal(quote.dueCents + Math.round(fee.amount * 100), 22638);
});
