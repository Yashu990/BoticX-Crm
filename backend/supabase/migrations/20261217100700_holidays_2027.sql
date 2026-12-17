-- India gazetted holidays 2027 (DoPT list, Delhi / New Delhi), as supplied by HR.
-- Dates that already carry an all-regions holiday are left alone; existing India rows get the official name.
insert into public.holidays (holiday_date, name, region_id, is_optional, note)
select v.d::date, v.n, r.id, false, 'India DoPT gazetted list 2027'
from (values
  ('2027-01-26', 'Republic Day'),
  ('2027-03-10', 'Id-ul-Fitr'),
  ('2027-03-23', 'Holi'),
  ('2027-03-26', 'Good Friday'),
  ('2027-04-15', 'Ram Navami'),
  ('2027-04-19', 'Mahavir Jayanti'),
  ('2027-05-17', 'Id-ul-Zuha (Bakrid)'),
  ('2027-05-20', 'Budha Purnima'),
  ('2027-06-16', 'Muharram'),
  ('2027-08-15', 'Independence Day / Milad-un-Nabi (Prophet Mohammad''s Birthday)'),
  ('2027-08-25', 'Janmashtami (Vaishnav)'),
  ('2027-10-02', 'Mahatma Gandhi''s Birthday'),
  ('2027-10-09', 'Dussehra (Vijaya Dashmi)'),
  ('2027-10-29', 'Diwali (Deepavali)'),
  ('2027-11-14', 'Guru Nanak''s Birthday'),
  ('2027-12-25', 'Christmas Day')
) as v(d, n)
join public.regions r on r.code = 'IN'
where not exists (select 1 from public.holidays h where h.holiday_date = v.d::date and h.region_id is null)
on conflict (holiday_date, region_id) do update set name = excluded.name, note = excluded.note;
