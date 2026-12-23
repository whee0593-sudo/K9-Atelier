import { NextResponse } from "next/server";
import { jsonError } from "@/lib/pets/errors";
import { ProfileValidationError, validateCustomerId } from "@/lib/profiles/validation";
import { mapStaffServiceError } from "@/lib/staff/api-errors";
import { getStaffSession } from "@/lib/staff/auth";
import { createAdminClient } from "@/lib/supabase/admin";

type RouteContext = {
  params: Promise<{ customerId: string }>;
};

async function handleGoogleReview(request: Request, { params }: RouteContext) {
  try {
    const session = await getStaffSession();
    if ("error" in session) return mapStaffServiceError(session.error);

    const customerId = validateCustomerId((await params).customerId);
    const admin = createAdminClient();
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id, customer_google_reviews ( customer_id )")
      .eq("id", customerId)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return mapStaffServiceError("not_found");

    if (request.method === "GET") {
      const review = profile.customer_google_reviews;
      const reviewed = Array.isArray(review) ? review.length > 0 : review != null;
      return NextResponse.json({ reviewed });
    }

    const body = await request.json().catch(() => null);
    const reviewed = body?.reviewed;
    if (typeof reviewed !== "boolean") {
      return jsonError("Choose whether the customer has left a Google review.", 400);
    }

    const reviews = admin.from("customer_google_reviews");
    const { error } = reviewed
      ? await reviews.upsert({ customer_id: customerId }, { ignoreDuplicates: true })
      : await reviews.delete().eq("customer_id", customerId);
    if (error) throw error;
    return NextResponse.json({ reviewed });
  } catch (error) {
    if (error instanceof ProfileValidationError) {
      return jsonError(error.message, 400, error.field);
    }
    console.error("Customer Google review status request failed:", error);
    return mapStaffServiceError("server");
  }
}

export const GET = handleGoogleReview;
export const PUT = handleGoogleReview;
