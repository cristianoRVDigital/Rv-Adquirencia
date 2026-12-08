create extension if not exists pgcrypto;

create table if not exists profiles (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  full_name text not null,
  role text not null check (role in ('supervisor', 'support', 'manager', 'admin')),
  active boolean not null default true,
  password_hash text not null,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);

create table if not exists customers (
  code text primary key,
  name text not null default '',
  seller text not null default '',
  supervisor text not null default '',
  city text not null default '',
  district text not null default '',
  acquirer text not null default '',
  next_visit text,
  data jsonb not null default '{}'::jsonb,
  updated_by uuid references profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists requests (
  id uuid primary key default gen_random_uuid(),
  protocol bigint generated always as identity unique,
  customer_code text not null,
  customer_name text not null,
  city text not null default '',
  district text not null default '',
  acquirer text not null check (acquirer in ('Stone', 'RV Pay', 'Equis', 'Pague Banck')),
  quantity integer not null check (quantity > 0),
  seller_name text not null,
  supervisor_id uuid not null references profiles (id) on delete restrict,
  supervisor_name text not null,
  note text not null default '',
  status text not null default 'pendente' check (status in ('pendente', 'aceita', 'processo', 'pronta', 'recusada', 'cancelada')),
  requested_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references profiles (id) on delete set null,
  processing_at timestamptz,
  processing_by uuid references profiles (id) on delete set null,
  ready_at timestamptz,
  ready_by uuid references profiles (id) on delete set null,
  rejected_at timestamptz,
  rejected_by uuid references profiles (id) on delete set null,
  reject_reason text
);

create index if not exists requests_queue_order on requests (requested_at, id);
create index if not exists requests_supervisor_period on requests (supervisor_id, requested_at);
create index if not exists requests_seller_period on requests (seller_name, requested_at);
create unique index if not exists requests_no_open_duplicate
  on requests (customer_code, acquirer)
  where status in ('pendente', 'aceita', 'processo');

create table if not exists request_status_history (
  id bigint generated always as identity primary key,
  request_id uuid not null references requests (id) on delete restrict,
  from_status text,
  to_status text not null,
  actor_id uuid references profiles (id) on delete set null,
  actor_name text not null,
  reason text,
  changed_at timestamptz not null default now()
);
create index if not exists request_status_history_order
  on request_status_history (request_id, changed_at, id);

create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references profiles (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_expiry on sessions (expires_at);

create table if not exists auth_login_attempts (
  attempt_key text primary key,
  failures integer not null default 0,
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz
);

create table if not exists customer_imports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles (id) on delete cascade,
  mode text not null check (mode in ('merge', 'replace')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours'
);

create table if not exists customer_import_rows (
  import_id uuid not null references customer_imports (id) on delete cascade,
  code text not null,
  payload jsonb not null,
  primary key (import_id, code)
);

create or replace function bootstrap_first_admin(p_email text, p_full_name text, p_password_hash text)
returns uuid
language plpgsql
as $$
declare
  created_id uuid;
begin
  perform pg_advisory_xact_lock(427109);
  if exists (select 1 from profiles where role = 'admin') then
    raise exception 'Já existe uma conta administradora.';
  end if;
  insert into profiles (email, full_name, role, active, password_hash)
  values (lower(trim(p_email)), trim(p_full_name), 'admin', true, p_password_hash)
  returning id into created_id;
  return created_id;
end
$$;

create or replace function create_request(
  p_request_id uuid,
  p_actor_id uuid,
  p_customer_code text,
  p_customer_name text,
  p_acquirer text,
  p_quantity integer,
  p_seller_name text,
  p_note text
)
returns setof requests
language plpgsql
as $$
declare
  actor_name text;
  actor_role text;
  customer_row customers%rowtype;
  created_request requests%rowtype;
begin
  perform pg_advisory_xact_lock(427108);
  select full_name, role into actor_name, actor_role
  from profiles where id = p_actor_id and active;
  if actor_role is distinct from 'supervisor' then
    raise exception 'Somente supervisores ativos podem registrar solicitações.';
  end if;
  if p_quantity < 1 or p_acquirer not in ('Stone', 'RV Pay', 'Equis', 'Pague Banck') then
    raise exception 'Quantidade ou adquirente inválida.';
  end if;
  select * into customer_row from customers where code = p_customer_code;
  if not found then
    raise exception 'O código do cliente não foi encontrado na base compartilhada.';
  end if;
  if exists (
    select 1 from requests
    where customer_code = p_customer_code
      and acquirer = p_acquirer
      and status in ('pendente', 'aceita', 'processo')
  ) then
    raise exception 'Já existe uma solicitação em aberto para este cliente e adquirente.';
  end if;

  insert into requests (
    id, customer_code, customer_name, city, district, acquirer, quantity,
    seller_name, supervisor_id, supervisor_name, note
  ) values (
    p_request_id, p_customer_code, coalesce(nullif(trim(p_customer_name), ''), customer_row.name),
    customer_row.city, customer_row.district, p_acquirer, p_quantity,
    coalesce(nullif(trim(p_seller_name), ''), customer_row.seller),
    p_actor_id, actor_name, coalesce(p_note, '')
  ) returning * into created_request;

  insert into request_status_history (request_id, from_status, to_status, actor_id, actor_name)
  values (created_request.id, null, 'pendente', p_actor_id, actor_name);
  return next created_request;
end
$$;

create or replace function transition_request(
  p_request_id uuid,
  p_actor_id uuid,
  p_next_status text,
  p_reason text default null
)
returns setof requests
language plpgsql
as $$
declare
  actor_name text;
  actor_role text;
  old_request requests%rowtype;
  changed_request requests%rowtype;
  first_pending_id uuid;
begin
  perform pg_advisory_xact_lock(427108);
  select full_name, role into actor_name, actor_role
  from profiles where id = p_actor_id and active;
  if actor_role is null or actor_role not in ('support', 'admin') then
    raise exception 'Somente suporte e administração ativos podem atualizar solicitações.';
  end if;
  select * into old_request from requests where id = p_request_id for update;
  if not found then
    raise exception 'Solicitação não encontrada.';
  end if;
  if (old_request.status, p_next_status) not in (
    ('pendente', 'aceita'), ('aceita', 'processo'), ('processo', 'pronta'),
    ('pendente', 'recusada'), ('aceita', 'recusada'), ('processo', 'recusada')
  ) then
    raise exception 'Transição de status inválida.';
  end if;
  if p_next_status = 'recusada' and nullif(trim(p_reason), '') is null then
    raise exception 'A recusa exige um motivo.';
  end if;
  if p_next_status = 'aceita' then
    select id into first_pending_id
    from requests where status = 'pendente'
    order by requested_at, id limit 1;
    if first_pending_id is distinct from p_request_id then
      raise exception 'A fila deve ser atendida da solicitação mais antiga para a mais recente.';
    end if;
  end if;

  update requests set
    status = p_next_status,
    accepted_at = case when p_next_status = 'aceita' then now() else accepted_at end,
    accepted_by = case when p_next_status = 'aceita' then p_actor_id else accepted_by end,
    processing_at = case when p_next_status = 'processo' then now() else processing_at end,
    processing_by = case when p_next_status = 'processo' then p_actor_id else processing_by end,
    ready_at = case when p_next_status = 'pronta' then now() else ready_at end,
    ready_by = case when p_next_status = 'pronta' then p_actor_id else ready_by end,
    rejected_at = case when p_next_status = 'recusada' then now() else rejected_at end,
    rejected_by = case when p_next_status = 'recusada' then p_actor_id else rejected_by end,
    reject_reason = case when p_next_status = 'recusada' then trim(p_reason) else reject_reason end
  where id = p_request_id
  returning * into changed_request;

  insert into request_status_history (request_id, from_status, to_status, actor_id, actor_name, reason)
  values (p_request_id, old_request.status, p_next_status, p_actor_id, actor_name, nullif(trim(p_reason), ''));
  return next changed_request;
end
$$;

create or replace function finalize_customer_import(p_import_id uuid, p_actor_id uuid)
returns integer
language plpgsql
as $$
declare
  import_mode text;
  imported_count integer;
begin
  if not exists (
    select 1 from profiles where id = p_actor_id and active and role in ('admin', 'support')
  ) then
    raise exception 'Somente administração e suporte ativos podem importar a base.';
  end if;
  select mode into import_mode
  from customer_imports
  where id = p_import_id and owner_id = p_actor_id and expires_at > now()
  for update;
  if not found then
    raise exception 'A sessão de importação expirou ou não pertence a este usuário.';
  end if;
  if not exists (select 1 from customer_import_rows where import_id = p_import_id) then
    raise exception 'A importação não contém registros.';
  end if;
  if import_mode = 'replace' then
    delete from customers;
  end if;
  insert into customers (
    code, name, seller, supervisor, city, district, acquirer, next_visit, data, updated_by, updated_at
  )
  select
    payload->>'code', coalesce(payload->>'name', ''), coalesce(payload->>'seller', ''),
    coalesce(payload->>'supervisor', ''), coalesce(payload->>'city', ''),
    coalesce(payload->>'district', ''), coalesce(payload->>'acquirer', ''),
    nullif(payload->>'next_visit', ''), coalesce(payload->'data', '{}'::jsonb), p_actor_id, now()
  from customer_import_rows where import_id = p_import_id
  on conflict (code) do update set
    name = excluded.name,
    seller = excluded.seller,
    supervisor = excluded.supervisor,
    city = excluded.city,
    district = excluded.district,
    acquirer = excluded.acquirer,
    next_visit = excluded.next_visit,
    data = excluded.data,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;
  get diagnostics imported_count = row_count;
  delete from customer_imports where id = p_import_id;
  return imported_count;
end
$$;

revoke all on function create_request(uuid, uuid, text, text, text, integer, text, text) from public;
revoke all on function transition_request(uuid, uuid, text, text) from public;
revoke all on function finalize_customer_import(uuid, uuid) from public;

create or replace function update_user_profile(
  p_actor_id uuid,
  p_target_id uuid,
  p_email text,
  p_full_name text,
  p_role text,
  p_active boolean,
  p_password_hash text default null
)
returns setof profiles
language plpgsql
as $$
declare
  actor_role text;
  target profiles%rowtype;
  updated profiles%rowtype;
  active_admin_count integer;
begin
  perform pg_advisory_xact_lock(427109);
  select role into actor_role from profiles where id = p_actor_id and active;
  if actor_role is distinct from 'admin' then
    raise exception 'Apenas administradores ativos podem gerenciar contas.';
  end if;
  select * into target from profiles where id = p_target_id for update;
  if not found then
    raise exception 'Usuário não encontrado.';
  end if;
  if target.id = p_actor_id and (
    lower(target.email) is distinct from lower(trim(p_email))
    or target.role is distinct from p_role
    or target.active is distinct from p_active
    or p_password_hash is not null
  ) then
    raise exception 'Por segurança, sua própria conta não pode alterar e-mail, perfil, situação ou senha temporária nesta tela.';
  end if;
  if target.role = 'admin' and target.active and (p_role <> 'admin' or not p_active) then
    select count(*) into active_admin_count from profiles where role = 'admin' and active;
    if active_admin_count <= 1 then
      raise exception 'O último administrador ativo não pode ser desativado ou rebaixado.';
    end if;
  end if;
  update profiles set
    email = lower(trim(p_email)),
    full_name = trim(p_full_name),
    role = p_role,
    active = p_active,
    password_hash = coalesce(p_password_hash, password_hash),
    must_change_password = case when p_password_hash is null then must_change_password else true end,
    updated_at = now()
  where id = p_target_id
  returning * into updated;
  return next updated;
end
$$;

create or replace function delete_user_profile(p_actor_id uuid, p_target_id uuid)
returns boolean
language plpgsql
as $$
declare
  actor_role text;
  target profiles%rowtype;
  active_admin_count integer;
  linked_count integer;
begin
  perform pg_advisory_xact_lock(427109);
  select role into actor_role from profiles where id = p_actor_id and active;
  if actor_role is distinct from 'admin' then
    raise exception 'Apenas administradores ativos podem gerenciar contas.';
  end if;
  if p_actor_id = p_target_id then
    raise exception 'Você não pode excluir sua própria conta.';
  end if;
  select * into target from profiles where id = p_target_id for update;
  if not found then
    raise exception 'Usuário não encontrado.';
  end if;
  if target.role = 'admin' and target.active then
    select count(*) into active_admin_count from profiles where role = 'admin' and active;
    if active_admin_count <= 1 then
      raise exception 'O último administrador ativo não pode ser excluído.';
    end if;
  end if;
  select
    (select count(*) from requests where supervisor_id = p_target_id or accepted_by = p_target_id or processing_by = p_target_id or ready_by = p_target_id or rejected_by = p_target_id)
    + (select count(*) from request_status_history where actor_id = p_target_id)
    + (select count(*) from customers where updated_by = p_target_id)
  into linked_count;
  if linked_count > 0 then
    raise exception 'A conta possui % registro(s) vinculado(s) e não pode ser excluída. Desative-a para preservar o histórico.', linked_count;
  end if;
  delete from profiles where id = p_target_id;
  return true;
end
$$;

revoke all on function bootstrap_first_admin(text, text, text) from public;
revoke all on function update_user_profile(uuid, uuid, text, text, text, boolean, text) from public;
revoke all on function delete_user_profile(uuid, uuid) from public;
