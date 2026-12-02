-- New profiles start their tracked day at midnight (existing profiles keep their saved value).
alter table public.profiles alter column day_start_hour set default 0;
