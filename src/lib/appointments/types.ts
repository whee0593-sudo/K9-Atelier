import type { AllergySnapshot } from "@/lib/allergies";
import type { SpaGoalId } from "@/lib/spa-goals";
import type { VaccinationBookingStatus } from "@/lib/vaccinations/types";

export type AppointmentStatus =
  | "pending_confirmation"
  | "confirmed"
  | "cancelled";

export type AppointmentWriteInput = {
  petId: string;
  serviceId: string;
  serviceName: string;
  addOnIds: string[];
  addOnOptions: Record<string, string>;
  spaGoals?: SpaGoalId[];
  address: {
    street: string;
    city: string;
    state: string;
    zip: string;
  };
  travelDistanceMiles: number;
  travelFee: number;
  appointmentDate: string;
  appointmentTime: string;
  /** On-the-hour start in minutes from midnight (e.g. 540 = 9:00 AM). */
  slotStartMinutes: number;
  timePreference: "morning" | "afternoon";
  addressLat: number;
  addressLon: number;
  estimatedTotal: number;
  paymentMethodId: string;
  /** Stable for one booking intent. Retries reuse it. A new intent uses a new key. */
  idempotencyKey: string;
  customerPhone: string;
  customerFirstName: string;
  customerLastName: string;
  referralCode?: string;
};

export type AppointmentRecord = {
  id: string;
  customerId: string;
  petId: string;
  petName: string;
  petBreed: string;
  petWeightLbs?: number | null;
  customerAddDogRequest?: boolean;
  serviceId: string;
  serviceName: string;
  addOnIds: string[];
  addOnOptions: Record<string, string>;
  spaGoals?: SpaGoalId[];
  allergySnapshot?: AllergySnapshot | null;
  addressStreet: string;
  addressCity: string;
  addressState: string;
  addressZip: string;
  travelDistanceMiles: number;
  travelFee: number;
  appointmentDate: string;
  appointmentTime: string;
  scheduledStart: number | null;
  timePreference: "morning" | "afternoon" | null;
  timezone: string;
  estimatedTotal: number | null;
  newClientDeposit: number | null;
  vaccinationStatusAtBooking: VaccinationBookingStatus | null;
  status: AppointmentStatus;
  confirmedAt: string | null;
  /** Customer confirmed through the appointment link or replied C (or YES) by SMS. Separate from staff confirmedAt. */
  customerConfirmedAt: string | null;
  staffCreated?: boolean;
  awaitingCustomerConfirm?: boolean;
  createdAt: string;
  visitId?: string | null;
  pricedAddOns?: import("@/lib/charges/visit-line-items").PricedAddOnSnapshot[] | null;
  estimatedDurationMinutes?: number | null;
};

export type AdminAppointmentRecord = AppointmentRecord & {
  bookingAttribution?: import("@/lib/booking-attribution").AdminBookingAttribution | null;
  customerEmail: string;
  customerName: string | null;
  customerFirstName: string | null;
  customerLastName: string | null;
  customerPhone: string | null;
  reminderSmsSentAt: string | null;
  textedArrivalTime?: string;
  enRouteSmsSentAt: string | null;
  visitStartedAt?: string | null;
  visitEndedAt?: string | null;
  serviceStartedAt: string | null;
  serviceEndedAt: string | null;
  /** Existing pet weight, when the appointment query joined pets.weight_lbs. */
  petWeightLbs?: number | null;
};

export type AppointmentRow = {
  id: string;
  customer_id: string;
  pet_id: string;
  service_id: string;
  service_name: string;
  add_on_ids: string[];
  add_on_options: Record<string, string> | null;
  spa_goals?: string[] | null;
  allergy_snapshot?: AllergySnapshot | Record<string, unknown> | null;
  address_street: string;
  address_city: string;
  address_state: string;
  address_zip: string;
  visit_id?: string | null;
  visit_sequence?: number | null;
  travel_distance_miles: number;
  travel_fee: number;
  service_price?: number | null;
  estimated_duration_minutes?: number | null;
  appointment_date: string;
  appointment_time: string | null;
  scheduled_start?: number | null;
  time_preference?: "morning" | "afternoon" | null;
  address_lat?: number | null;
  address_lon?: number | null;
  timezone: string;
  estimated_total: number | null;
  new_client_deposit: number | null;
  vaccination_status_at_booking: string | null;
  status: AppointmentStatus;
  confirmed_at: string | null;
  customer_confirmed_at?: string | null;
  staff_created?: boolean | null;
  customer_confirm_token_hash?: string | null;
  customer_confirm_expires_at?: string | null;
  created_at: string;
  reminder_sms_sent_at?: string | null;
  en_route_sms_sent_at?: string | null;
  visits?: { service_started_at: string | null; service_ended_at: string | null } | { service_started_at: string | null; service_ended_at: string | null }[] | null;
  service_started_at?: string | null;
  service_ended_at?: string | null;
  followup_sent_at?: string | null;
  pets?:
    | { name: string; breed: string; weight_lbs?: number | null }
    | { name: string; breed: string; weight_lbs?: number | null }[]
    | null;
  profiles?: {
    email: string;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
  } | {
    email: string;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
  }[] | null;
};
