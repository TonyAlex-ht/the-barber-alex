-- COMPROBACIÓN DE LA CUENTA ADMINISTRADORA
-- Ejecuta en Supabase > SQL Editor. Debe aparecer tu UID y el correo de tu cuenta.
select au.id as auth_user_id, au.email, ad.user_id as registered_admin_id
from auth.users au
left join public.admin_users ad on ad.user_id = au.id
where au.id = 'b252759b-40b6-4874-ae44-82c83928e761';

-- Debe existir una función pública is_admin que devuelve boolean.
select n.nspname as schema_name, p.proname as function_name,
       pg_get_function_result(p.oid) as return_type
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='is_admin';

-- Comprueba que RLS esté activado en las tablas privadas.
select schemaname, tablename, rowsecurity
from pg_tables
where schemaname='public' and tablename in ('bookings','blocked_times','admin_users');
