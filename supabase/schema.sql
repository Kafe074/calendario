-- =========================================================
--  JUNTA - Esquema de base de datos (Supabase / PostgreSQL)
--  Ejecutar una sola vez en: Supabase > SQL Editor > New query
-- =========================================================

-- Periodos (un periodo = un año de junta, termina con el reparto)
create table if not exists periodos (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre        text not null,
  fecha_inicio  date not null,
  fecha_cierre  date,
  cerrado       boolean not null default false,
  saldo_inicial numeric(12,2) not null default 0,
  aporte_cupo   numeric(12,2) not null default 200,
  tope_cupo     numeric(12,2) not null default 2600,
  interes_pct   numeric(5,2)  not null default 5,
  multa_no_pago numeric(12,2) not null default 5,
  multa_tarde   numeric(12,2) not null default 2,
  abarrotes_cupo numeric(12,2) not null default 0,  -- monto en víveres por cupo (configurable cada año)
  created_at    timestamptz not null default now()
);

-- Socios (por periodo, porque los cupos o la opción de abarrotes pueden cambiar cada año)
create table if not exists socios (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  periodo_id  bigint not null references periodos(id) on delete cascade,
  nombre      text not null,
  telefono    text,
  cupos       int not null default 1 check (cupos > 0),
  abarrotes   boolean not null default false,
  activo      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Reuniones mensuales (primer domingo de cada mes)
create table if not exists reuniones (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  periodo_id  bigint not null references periodos(id) on delete cascade,
  fecha       date not null,
  unique (periodo_id, fecha)
);

-- Aportes de cada socio en cada reunión
create table if not exists aportes (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reunion_id  bigint not null references reuniones(id) on delete cascade,
  socio_id    bigint not null references socios(id) on delete cascade,
  monto       numeric(12,2) not null,
  fecha_pago  date not null default current_date,
  unique (reunion_id, socio_id)
);

-- Multas (S/5 no pagó ese día, S/2 tarde a la reunión, u otra)
create table if not exists multas (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  periodo_id  bigint not null references periodos(id) on delete cascade,
  reunion_id  bigint references reuniones(id) on delete set null,
  socio_id    bigint not null references socios(id) on delete cascade,
  motivo      text not null,          -- 'no_pago' | 'tarde' | 'otra'
  monto       numeric(12,2) not null,
  pagada      boolean not null default false,
  fecha_pago  date,
  created_at  timestamptz not null default now()
);

-- Préstamos
create table if not exists prestamos (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  periodo_id  bigint not null references periodos(id) on delete cascade,
  socio_id    bigint not null references socios(id) on delete cascade,
  monto       numeric(12,2) not null check (monto > 0),
  meses       int not null check (meses > 0),
  interes_pct numeric(5,2) not null,
  fecha       date not null,
  nota        text,
  created_at  timestamptz not null default now()
);

-- Cuotas de cada préstamo
create table if not exists cuotas (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  prestamo_id bigint not null references prestamos(id) on delete cascade,
  numero      int not null,
  vence       date not null,
  capital     numeric(12,2) not null,
  interes     numeric(12,2) not null,
  pagada      boolean not null default false,
  fecha_pago  date,
  unique (prestamo_id, numero)
);

-- Otros movimientos de caja (ingresos/egresos extra, ajustes)
create table if not exists movimientos (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  periodo_id  bigint not null references periodos(id) on delete cascade,
  tipo        text not null check (tipo in ('ingreso','egreso')),
  monto       numeric(12,2) not null check (monto > 0),
  concepto    text not null,
  fecha       date not null default current_date,
  created_at  timestamptz not null default now()
);

-- ===== Seguridad: cada usuario solo ve sus propios datos =====
do $$
declare t text;
begin
  foreach t in array array['periodos','socios','reuniones','aportes','multas','prestamos','cuotas','movimientos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "solo_dueno" on %I', t);
    execute format('create policy "solo_dueno" on %I for all using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t);
  end loop;
end $$;
