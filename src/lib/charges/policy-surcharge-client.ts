import { POLICY_SURCHARGE_TERMS_VERSION } from "./policy-surcharge-terms";
export async function setPolicySurchargeConsent(paymentMethodId: string, agreed: boolean) {
  const response = await fetch("/api/booking/policy-surcharge-consent", {
    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paymentMethodId, version: POLICY_SURCHARGE_TERMS_VERSION, agreed }),
  });
  if (!response.ok) throw new Error("Could not save your payment authorization. Please try again.");
}
