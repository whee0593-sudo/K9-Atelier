# Birthday and vaccination reminders

- Customer SMS and email are sent in English.
- Pet birthday: 14 calendar days before the annual birthday; includes the birthday gift pack.
- Owner birthday: on the birthday, once per owner, including all active pet names.
- Rabies vaccination: 14 days before the expiration on the pet profile (latest non-rejected upload as a legacy fallback). The current system records Rabies only. Medical exemptions are excluded.
- Archived pets are excluded. Missing birthdays or expiration dates do not produce reminders.
- February 29 birthdays are observed on February 28 in non-leap years.
- `/api/cron/lifecycle-reminders` runs daily at 15:00 UTC (10am EST / 11am EDT). It requires the existing `CRON_SECRET` bearer token.
- `?dryRun=1` performs read-only candidate selection and returns counts and configuration status; it sends no messages and returns no customer details.
- Existing communication logs provide separate durable idempotency keys per event date, customer, pet, and channel. Repeated/concurrent runs do not resend accepted messages. Uncertain provider outcomes remain held by the existing communications system.
- New-booking merchant SMS appends `VACCINE DUE` with each overdue pet and expiration date. This reads the latest profile/upload data rather than the old booking snapshot. Updating the expiration removes the note from subsequent bookings. An optional lookup failure does not block booking.
- No additional database migration or provider is required. Uses existing Twilio, Resend and Supabase server credentials.
