-- AJUSTE DE ZONA HORARIA: America/Mexico_City
-- Ejecuta este bloque en Supabase > SQL Editor antes de publicar.
-- Mantiene la misma lógica de disponibilidad, pero usa fecha y hora de Oaxaca/CDMX.

create or replace function public.create_booking(
  p_customer_name text,
  p_phone text,
  p_service text,
  p_appointment_date date,
  p_start_time time,
  p_address text default null
)
returns table(booking_id uuid, confirmation text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hours public.business_hours%rowtype;
  v_end time;
  v_id uuid;
  v_today date := (now() at time zone 'America/Mexico_City')::date;
  v_now time := (now() at time zone 'America/Mexico_City')::time;
begin
  if p_appointment_date < v_today then
    raise exception 'No puedes reservar una fecha pasada.';
  end if;
  if length(trim(coalesce(p_customer_name,''))) < 2 or length(trim(coalesce(p_phone,''))) < 7 then
    raise exception 'Revisa tu nombre y teléfono.';
  end if;
  if p_service not in ('Corte clásico','Corte degradado','Corte a domicilio') then
    raise exception 'Servicio no válido.';
  end if;
  if p_service = 'Corte a domicilio' and length(trim(coalesce(p_address,''))) < 5 then
    raise exception 'Escribe la dirección del servicio a domicilio.';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_appointment_date::text));
  select * into v_hours from public.business_hours
  where day_of_week = extract(dow from p_appointment_date)::int;
  if not found or not v_hours.is_open then raise exception 'La barbería está cerrada ese día.'; end if;

  v_end := p_start_time + interval '45 minutes';
  if p_start_time < v_hours.opens_at or v_end > v_hours.closes_at then
    raise exception 'La hora elegida está fuera del horario de atención.';
  end if;
  if p_start_time < time '14:00' and v_end > time '13:00' then
    raise exception 'Ese horario coincide con el descanso de 13:00 a 14:00.';
  end if;
  if p_appointment_date = v_today and p_start_time <= v_now then
    raise exception 'Ese horario ya pasó.';
  end if;
  if exists (
    select 1 from public.bookings b
    where b.appointment_date = p_appointment_date and b.status = 'reservada'
      and b.start_time < v_end
      and b.start_time + make_interval(mins => b.duration_minutes) > p_start_time
  ) then raise exception 'Ese horario acaba de ser reservado. Elige otro.'; end if;
  if exists (
    select 1 from public.blocked_times bt
    where bt.block_date = p_appointment_date and bt.start_time < v_end
      and bt.start_time + make_interval(mins => bt.duration_minutes) > p_start_time
  ) then raise exception 'Ese horario no está disponible.'; end if;

  insert into public.bookings(customer_name,phone,service,appointment_date,start_time,address)
  values(trim(p_customer_name),trim(p_phone),p_service,p_appointment_date,p_start_time,
    case when p_service='Corte a domicilio' then trim(p_address) else null end)
  returning id into v_id;
  return query select v_id,'Reservación recibida'::text;
end;
$$;

create or replace function public.available_slots(p_date date)
returns table(slot_time time)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hours public.business_hours%rowtype;
  v_t time;
  v_today date := (now() at time zone 'America/Mexico_City')::date;
  v_now time := (now() at time zone 'America/Mexico_City')::time;
begin
  if p_date < v_today then return; end if;
  select * into v_hours from public.business_hours
  where day_of_week = extract(dow from p_date)::int;
  if not found or not v_hours.is_open then return; end if;

  v_t := v_hours.opens_at;
  while v_t + interval '45 minutes' <= v_hours.closes_at loop
    if not (v_t < time '14:00' and v_t + interval '45 minutes' > time '13:00')
      and not (p_date = v_today and v_t <= v_now)
      and not exists (
        select 1 from public.bookings b where b.appointment_date=p_date and b.status='reservada'
          and b.start_time < v_t + interval '45 minutes'
          and b.start_time + make_interval(mins => b.duration_minutes) > v_t
      )
      and not exists (
        select 1 from public.blocked_times bt where bt.block_date=p_date
          and bt.start_time < v_t + interval '45 minutes'
          and bt.start_time + make_interval(mins => bt.duration_minutes) > v_t
      )
    then slot_time := v_t; return next; end if;
    v_t := v_t + interval '45 minutes';
  end loop;
end;
$$;

revoke all on function public.create_booking(text,text,text,date,time,text) from public;
revoke all on function public.available_slots(date) from public;
grant execute on function public.create_booking(text,text,text,date,time,text) to anon, authenticated;
grant execute on function public.available_slots(date) to anon, authenticated;
