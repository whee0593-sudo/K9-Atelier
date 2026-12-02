alter table public.pets
  add column grooming_schedule jsonb,
  add constraint pets_grooming_schedule_valid check (
    grooming_schedule is null or (
      jsonb_typeof(grooming_schedule) = 'object'
      and grooming_schedule ?& array['frequency', 'weekdays', 'time']
      and grooming_schedule->'frequency' in ('2'::jsonb, '4'::jsonb, '6'::jsonb)
      and grooming_schedule->'time' in ('"morning"'::jsonb, '"afternoon"'::jsonb, '"either"'::jsonb)
      and case when jsonb_typeof(grooming_schedule->'weekdays') = 'array' then
        (grooming_schedule->'weekdays' = '["any"]'::jsonb
          or (jsonb_array_length(grooming_schedule->'weekdays') > 0
            and grooming_schedule->'weekdays' <@ '["Monday","Tuesday","Wednesday","Thursday","Friday"]'::jsonb
            and jsonb_array_length(grooming_schedule->'weekdays') =
              (case when grooming_schedule->'weekdays' ? 'Monday' then 1 else 0 end
               + case when grooming_schedule->'weekdays' ? 'Tuesday' then 1 else 0 end
               + case when grooming_schedule->'weekdays' ? 'Wednesday' then 1 else 0 end
               + case when grooming_schedule->'weekdays' ? 'Thursday' then 1 else 0 end
               + case when grooming_schedule->'weekdays' ? 'Friday' then 1 else 0 end)))
        else false end
    )
  );

grant select (grooming_schedule), insert (grooming_schedule), update (grooming_schedule)
  on public.pets to authenticated;
