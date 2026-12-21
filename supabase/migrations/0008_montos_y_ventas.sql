-- ============================================================================
-- Maick Barber King · Monto cobrado en los cortes y venta de productos desde el panel
--
-- Cómo usarlo: Supabase → SQL Editor → pega todo este archivo → Run. Se puede volver a correr.
-- Requiere haber corrido antes 0001 a 0007.
-- ⚠️ Córrelo ANTES de publicar la página nueva: el panel nuevo lee estas columnas y tablas.
--
-- Qué agrega:
--   • Columna `monto` en reservas: lo que se cobró de verdad en un corte anotado a mano.
--     Si está vacía (citas de la página), el panel usa el precio de la lista de servicios.
--   • registrar_corte ahora recibe p_monto (Bs). Sirve para combinados o extras
--     ("Corte + barba + tinte") con el monto que se cobró en el local.
--   • Tabla `ventas`: productos vendidos en el local, con cantidad y monto cobrado.
--     Solo los administradores pueden verla, anotar y quitar ventas.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Monto cobrado en cortes manuales
-- ---------------------------------------------------------------------------
alter table public.reservas add column if not exists monto integer;
alter table public.reservas drop constraint if exists reservas_monto_valido;
alter table public.reservas add constraint reservas_monto_valido
  check (monto is null or monto between 0 and 10000);

-- La versión vieja (sin monto) se reemplaza: así el panel no puede llamar a la equivocada.
drop function if exists public.registrar_corte(text, text, date, time, integer, text);

create or replace function public.registrar_corte(
  p_barbero      text,
  p_servicio     text,
  p_fecha        date,
  p_hora         time,
  p_duracion_min integer,
  p_cliente      text default null,
  p_monto        integer default null
)
returns table (id uuid, codigo text)
language plpgsql
volatile
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_inicio   timestamptz := (p_fecha + p_hora) at time zone 'America/La_Paz';
  v_servicio text := btrim(regexp_replace(coalesce(p_servicio, ''), '\s+', ' ', 'g'));
  v_cliente  text := coalesce(
    nullif(btrim(regexp_replace(coalesce(p_cliente, ''), '\s+', ' ', 'g')), ''),
    'Cliente en local'
  );
begin
  if not public.es_admin() then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if p_duracion_min is null or p_duracion_min < 5 or p_duracion_min > 300
     or char_length(v_servicio) < 2 or char_length(v_servicio) > 80
     or char_length(v_cliente) < 2 or char_length(v_cliente) > 60
     or (p_monto is not null and (p_monto < 0 or p_monto > 10000))
     or v_inicio < now() - interval '62 days' or v_inicio > now() + interval '62 days' then
    raise exception 'DATOS_INVALIDOS' using errcode = 'P0001';
  end if;

  begin
    return query
      insert into reservas as r (barbero, servicio, inicio, fin, cliente, estado, origen, monto)
      values (p_barbero, v_servicio, v_inicio, v_inicio + make_interval(mins => p_duracion_min),
              v_cliente, 'asistio', 'manual', p_monto)
      returning r.id, r.codigo;
  exception
    when check_violation then
      raise exception 'DATOS_INVALIDOS' using errcode = 'P0001';
  end;
end;
$$;

revoke all on function public.registrar_corte(text, text, date, time, integer, text, integer) from public;
grant execute on function public.registrar_corte(text, text, date, time, integer, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Ventas de productos en el local
-- ---------------------------------------------------------------------------
create table if not exists public.ventas (
  id          uuid primary key default gen_random_uuid(),
  producto    text not null check (char_length(producto) between 2 and 80),
  cantidad    integer not null default 1 check (cantidad between 1 and 50),
  monto       integer not null check (monto between 0 and 100000),
  vendida_en  timestamptz not null default now(),
  creada_en   timestamptz not null default now()
);
create index if not exists ventas_vendida_en on public.ventas (vendida_en);

comment on table public.ventas is
  'Productos vendidos en el local, anotados desde el panel. monto = total cobrado en Bs.';

alter table public.ventas enable row level security;
revoke all on public.ventas from anon, authenticated;
grant select, insert, delete on public.ventas to authenticated;

drop policy if exists admin_lee_ventas on public.ventas;
create policy admin_lee_ventas on public.ventas
  for select to authenticated using (public.es_admin());

drop policy if exists admin_anota_ventas on public.ventas;
create policy admin_anota_ventas on public.ventas
  for insert to authenticated with check (public.es_admin());

drop policy if exists admin_quita_ventas on public.ventas;
create policy admin_quita_ventas on public.ventas
  for delete to authenticated using (public.es_admin());

-- Respaldo (npm run respaldo): la clave secreta de solo lectura también lee las ventas.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.ventas to service_role;
  end if;
end;
$$;
