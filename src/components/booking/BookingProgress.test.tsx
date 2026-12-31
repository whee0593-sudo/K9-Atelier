import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BookingProgress } from "@/components/booking/BookingProgress";

describe("BookingProgress", () => {
  it("renders the seven booking steps and marks the current one", () => {
    const html = renderToStaticMarkup(<BookingProgress currentStep={2} />);
    assert.match(html, /01 About Your Pup/);
    assert.match(html, /02 Service/);
    assert.match(html, /03 Date &amp; Time/);
    assert.match(html, /04 Contact Details/);
    assert.match(html, /05 Estimate/);
    assert.match(html, /06 Secure Your Appointment/);
    assert.match(html, /07 Confirm/);
  });

  it("uses a compact mobile progress label and indicator", () => {
    const html = renderToStaticMarkup(<BookingProgress currentStep={2} />);
    assert.match(html, /Step 2 of 7/);
    assert.match(html, />Service</);
    assert.match(html, /role="progressbar"/);
    assert.match(html, /aria-valuenow="2"/);
    assert.match(html, /sm:hidden/);
    assert.match(html, /hidden flex-wrap gap-x-4 gap-y-3 sm:flex/);
  });

  it("omits contact details and renumbers steps when saved contact details are used", () => {
    const intro = renderToStaticMarkup(<BookingProgress currentStep={1} skipContactDetails />);
    assert.doesNotMatch(intro, /Contact Details/);
    assert.match(intro, /04 Estimate/);

    const estimate = renderToStaticMarkup(<BookingProgress currentStep={5} skipContactDetails />);
    assert.doesNotMatch(estimate, /Contact Details/);
    assert.match(estimate, /Step 4 of 6/);
    assert.match(estimate, /aria-valuenow="4"/);
    assert.match(estimate, /05 Secure Your Appointment/);
    assert.match(estimate, /06 Confirm/);
  });

  it("includes the estimate in the introductory overview", () => {
    const intro = renderToStaticMarkup(<BookingProgress currentStep={1} />);
    assert.match(intro, /01 About Your Pup/);
    assert.match(intro, /04 Contact Details/);
    assert.match(intro, /05 Estimate/);
    assert.match(intro, /06 Confirm/);
    assert.doesNotMatch(intro, /Secure Your Appointment/);
    const card = renderToStaticMarkup(<BookingProgress currentStep={6} />);
    assert.match(card, /Step 6 of 7/);
    assert.match(card, /Secure Your Appointment/);
    const confirm = renderToStaticMarkup(<BookingProgress currentStep={7} />);
    assert.match(confirm, /Step 7 of 7/);
  });

});
