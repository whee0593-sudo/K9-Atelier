import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Elements } from "@stripe/react-stripe-js";
import { AddCardForm } from "@/components/account/PaymentMethodsManager";
import { BookingPaymentNotice, BookingPaymentStep } from "@/components/booking/BookingPaymentStep";

const formProps = {
  clientSecret: "seti_test_secret",
  onSaved: () => {},
  onCancel: () => {},
};

function renderForm(bookingCardCopy = false) {
  return renderToStaticMarkup(
    <Elements stripe={null} options={{ clientSecret: "seti_test_secret" }}>
      <AddCardForm
        {...formProps}
        allowWallets
        bookingCardCopy={bookingCardCopy}
      />
    </Elements>,
  );
}

describe("AddCardForm booking card copy", () => {
  it("shows the short payment preference above Save Card", () => {
    const html = renderForm(true);
    const preference = html.indexOf("Payment Preference");
    const backup = html.indexOf(
      "Cash, Zelle, or debit card payments are preferred upon completion of your service. Your card is securely saved as a backup.",
    );
    const save = html.indexOf("Save Card");

    assert.ok(preference >= 0);
    assert.ok(backup > preference);
    assert.ok(save > backup);
    assert.equal(html.includes("Thank you for choosing K9 Atelier"), false);
    assert.equal(html.includes("Apple Pay or Google Pay"), false);
    assert.equal(html.includes("No charge at booking"), false);
    assert.match(html, /font-medium text-ink/);
    assert.match(html, /class="font-body text-base leading-relaxed text-ink">Cash, Zelle, or debit card/);
  });

  it("keeps account add-card free of the booking reservation notes", () => {
    const html = renderForm(false);
    assert.equal(html.includes("Payment Preference"), false);
    assert.equal(html.includes("Cash, Zelle, or debit card"), false);
    assert.equal(
      html.includes("A card on file is required to reserve your appointment."),
      false,
    );
    assert.match(html, /Apple Pay or Google Pay/);
    assert.match(html, /Save Card/);
  });
});

describe("BookingPaymentStep copy", () => {
  it("uses the short reservation copy and leaves out the old notices", () => {
    const html = renderToStaticMarkup(
      <BookingPaymentStep accountEmail="customer@example.com" onBack={() => {}} onComplete={() => {}} />,
    );
    const title = html.indexOf(">Payment Method</h2>");
    const notice = html.match(
      /<div class="font-body mt-3 max-w-xl space-y-2 text-lg font-normal leading-relaxed text-black md:text-xl">((?:<p>.*?<\/p>){4})<\/div>/,
    );
    const agreement = html.indexOf("I have read and agreed to");
    const reviewButton = html.indexOf(">Review &amp; Submit Booking</button>");

    assert.ok(title >= 0);
    assert.equal(html.includes(">Payment</p>"), false);
    assert.ok(notice?.index !== undefined && notice.index > title);
    assert.deepEqual(
      [...notice[1].matchAll(/<p>(.*?)<\/p>/g)].map(([, copy]) =>
        copy.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'"),
      ),
      [
        "A card on file is required to secure your appointment.",
        "You will not be charged today.",
        "Payment is due upon completion of your service.",
        "Cash, Zelle, debit cards, and prepaid cards are welcome.",
      ],
    );
    assert.deepEqual(
      [...notice[1].matchAll(/<strong class="font-bold underline decoration-deep-lavender underline-offset-4">(.*?)<\/strong>/g)]
        .map(([, word]) => word),
      ["secure", "not", "Cash, Zelle, debit cards, and prepaid cards"],
    );
    assert.equal((notice[1].match(/<strong\b/g) ?? []).length, 3);
    assert.equal(html.includes("Thank you!"), false);
    assert.ok(agreement > notice.index);
    assert.ok(reviewButton > agreement);
    assert.match(html, /href="\/faq#fees-policies"/);
    assert.doesNotMatch(html, /When enabled and permitted/);
    assert.match(html, /type="checkbox" required=""/);
    assert.match(html, /<button[^>]*disabled=""[^>]*>Review &amp; Submit Booking<\/button>/);
    assert.equal(html.includes("Two or more calendar days before"), false);
    assert.equal(html.includes("Leave a card on file"), false);
    assert.equal(html.includes("No charge at booking"), false);
    assert.equal(html.includes("Apple Pay or Google Pay"), false);
    assert.equal(html.includes("Confirm Appointment"), false);
    assert.equal(html.includes("text-xs italic"), false);
  });
});


it("shows the short surcharge notice with underlined credit card payments", () => {
  const html = renderToStaticMarkup(<BookingPaymentNotice surchargeBasisPoints={295} />);
  assert.match(html.replace(/<[^>]+>/g, "").replace(/<!--.*?-->/g, ""), /A 2\.95% credit card surcharge applies to credit card payments\./);
  assert.match(html, /<strong class="font-bold underline [^"]+">credit card payments<\/strong>/);
  assert.doesNotMatch(html, /No surcharge applies/);
  assert.doesNotMatch(renderToStaticMarkup(<BookingPaymentNotice />), /surcharge/i);
});
