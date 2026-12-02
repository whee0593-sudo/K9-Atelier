alter table public.pets
  drop constraint pets_grooming_schedule_valid,
  add constraint pets_grooming_schedule_valid check (
    grooming_schedule is null or (
      jsonb_typeof(grooming_schedule) = 'object'
      and grooming_schedule ?& array['frequency', 'weekdays', 'time']
      and case
        when grooming_schedule->'frequency' = '"other"'::jsonb then
          coalesce(jsonb_typeof(grooming_schedule->'customFrequency') = 'string'
            and btrim(grooming_schedule->>'customFrequency',
              U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') <> '', false)
        else grooming_schedule->'frequency' in ('2'::jsonb, '4'::jsonb, '6'::jsonb)
          and not (grooming_schedule ? 'customFrequency')
      end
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
