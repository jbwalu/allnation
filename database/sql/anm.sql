-- All Nations Ministries: tables and rules. Run by database/migrations/2026_12_18_000100_create_anm_tables.php.

-- All Nations Ministries: donated items, inventory and client requests.
--
-- Flow
--   Donor   : offers an item (photos, condition, collection or drop-off)
--   Staff   : accepts or declines, schedules collection, marks it received -> it becomes an inventory item
--   Client  : (approved by staff) browses available items, requests one, chooses pickup or delivery
--   Staff   : approves and schedules the request, marks it completed -> the item is given out
--
-- The server checks who may read and change each record (app/Support/Access.php);
-- these triggers enforce the business rules for every change, whoever makes it.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create sequence public.household_ref_seq;
create sequence public.item_ref_seq;

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Who is making the change
-- ---------------------------------------------------------------------------

-- The server sets anm.uid (the signed-in account) and anm.anon (1 for a temporary donor
-- sign-in) on its database connection for each request. Empty means the server itself,
-- for example during sign-up or maintenance, which these rules trust.
create function public.app_uid() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('anm.uid', true), '')::uuid;
$$;

create function public.app_is_anonymous() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(current_setting('anm.anon', true), '') = '1';
$$;

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------

create table public.app_settings (
  key   text primary key,
  value text not null
);

insert into public.app_settings (key, value) values
  ('max_open_requests', '3'),
  ('delivery_area', 'Belfast area');

-- ---------------------------------------------------------------------------
-- Profiles: one per account
-- ---------------------------------------------------------------------------

create table public.profiles (
  id             uuid primary key references public.users (id) on delete cascade,
  full_name      text not null default '',
  email          text,
  phone          text,
  postcode       text,
  household_size int check (household_size between 1 and 30),
  role           text not null default 'member' check (role in ('member', 'staff')),
  -- none: donor only; pending: asked to receive items; approved/declined: decided by staff
  client_status  text not null default 'none' check (client_status in ('none', 'pending', 'approved', 'declined')),
  household_ref  text unique,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = public.app_uid() and role = 'staff');
$$;

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, email, phone, postcode)
  values (
    new.id,
    coalesce(new.meta ->> 'full_name', ''),
    new.email,
    new.meta ->> 'phone',
    new.meta ->> 'postcode'
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on public.users
  for each row execute function public.handle_new_user();

-- Members may edit their own contact details and ask to become a client; only staff
-- (or the database owner, when public.app_uid() is null) may change role, approval or household ref.
create function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.app_uid() is null or public.is_staff() then
    if new.client_status = 'approved' and new.household_ref is null then
      new.household_ref := 'H-' || lpad(nextval('public.household_ref_seq')::text, 4, '0');
    end if;
    return new;
  end if;

  if new.role is distinct from old.role or new.household_ref is distinct from old.household_ref
     or new.email is distinct from old.email then
    raise exception 'Only ANM staff can change this.';
  end if;
  -- A temporary donor sign-in cannot ask to receive items.
  if new.client_status is distinct from old.client_status
     and public.app_is_anonymous() then
    raise exception 'Please create an account to ask for items.';
  end if;
  if new.client_status is distinct from old.client_status
     and not (new.client_status = 'pending' and old.client_status in ('none', 'declined')) then
    raise exception 'Only ANM staff can approve client accounts.';
  end if;
  return new;
end $$;

create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_guard();
create trigger set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Offers: items donors want to give
-- ---------------------------------------------------------------------------

create table public.offers (
  id              uuid primary key default gen_random_uuid(),
  -- Donors without an account get a temporary sign-in that ends after the offer is sent.
  donor_id        uuid not null default public.app_uid() references public.profiles (id) on delete cascade,
  donor_name      text check (length(donor_name) <= 120),
  donor_email     text check (length(donor_email) <= 200),
  category        text not null check (category in
                    ('Furniture', 'Appliances', 'Clothing', 'Bedding and linen', 'Kitchenware',
                     'Baby and children', 'Electronics', 'Other')),
  title           text not null check (length(trim(title)) between 2 and 120),
  description     text check (length(description) <= 2000),
  condition       text not null check (condition in ('New', 'Like new', 'Good', 'Fair')),
  photos          text[] not null default '{}' check (cardinality(photos) <= 6),
  method          text not null check (method in ('collection', 'drop_off')),
  address         text,
  postcode        text,
  contact_phone   text,
  preferred_dates text,
  status          text not null default 'submitted' check (status in
                    ('submitted', 'accepted', 'declined', 'scheduled', 'received', 'cancelled')),
  scheduled_at    timestamptz,
  staff_note      text,
  item_id         uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index offers_donor_idx on public.offers (donor_id);
create index offers_status_idx on public.offers (status);

create function public.offers_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if public.app_uid() is not null and not public.is_staff() then
      new.donor_id := public.app_uid();
      new.status := 'submitted';
      new.scheduled_at := null;
      new.staff_note := null;
      new.item_id := null;
      -- Contact details come from the form, or from the donor's account when left blank.
      select coalesce(nullif(trim(new.donor_name), ''), p.full_name),
             coalesce(nullif(trim(new.donor_email), ''), p.email),
             coalesce(nullif(trim(new.contact_phone), ''), p.phone)
        into new.donor_name, new.donor_email, new.contact_phone
        from public.profiles p where p.id = public.app_uid();
      if coalesce(trim(new.donor_name), '') = '' then
        raise exception 'Please give your name.';
      end if;
      if coalesce(trim(new.contact_phone), '') = '' then
        raise exception 'Please give a phone number so we can arrange a time.';
      end if;
      if exists (select 1 from unnest(new.photos) ph where split_part(ph, '/', 1) <> public.app_uid()::text) then
        raise exception 'Please upload the photos again.';
      end if;
    end if;
    if new.method = 'collection' and coalesce(trim(new.address), '') = '' then
      raise exception 'Please give the address we should collect from.';
    end if;
    return new;
  end if;

  if public.app_uid() is null or public.is_staff() then
    return new;
  end if;

  -- A donor can only withdraw an offer that has not been received yet.
  if old.status not in ('submitted', 'accepted', 'scheduled') or new.status <> 'cancelled' then
    raise exception 'You can only cancel an offer that has not been collected yet.';
  end if;
  new := old;
  new.status := 'cancelled';
  return new;
end $$;

create trigger offers_guard before insert or update on public.offers
  for each row execute function public.offers_guard();
create trigger set_updated_at before update on public.offers
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Items: the inventory
-- ---------------------------------------------------------------------------

create table public.items (
  id          uuid primary key default gen_random_uuid(),
  ref         text not null unique default 'ANM-' || lpad(nextval('public.item_ref_seq')::text, 4, '0'),
  offer_id    uuid references public.offers (id) on delete set null,
  category    text not null check (category in
                ('Furniture', 'Appliances', 'Clothing', 'Bedding and linen', 'Kitchenware',
                 'Baby and children', 'Electronics', 'Other')),
  title       text not null,
  description text,
  condition   text not null check (condition in ('New', 'Like new', 'Good', 'Fair')),
  photos      text[] not null default '{}',
  location    text,
  status      text not null default 'available' check (status in ('available', 'reserved', 'given', 'disposed')),
  given_at    timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index items_status_idx on public.items (status);

alter table public.offers
  add constraint offers_item_fk foreign key (item_id) references public.items (id) on delete set null;

create trigger set_updated_at before update on public.items
  for each row execute function public.set_updated_at();

-- Staff: turn an accepted offer into an inventory item once it has arrived.
create function public.receive_offer(p_offer uuid, p_location text default null)
returns public.items
language plpgsql security definer set search_path = '' as $$
declare
  o public.offers;
  i public.items;
begin
  if not public.is_staff() then
    raise exception 'Only ANM staff can do this.';
  end if;
  select * into o from public.offers where id = p_offer for update;
  if not found then
    raise exception 'Offer not found.';
  end if;
  if o.status not in ('accepted', 'scheduled') then
    raise exception 'Accept the offer before marking it received.';
  end if;
  insert into public.items (offer_id, category, title, description, condition, photos, location)
  values (o.id, o.category, o.title, o.description, o.condition, o.photos, p_location)
  returning * into i;
  update public.offers set status = 'received', item_id = i.id where id = o.id;
  return i;
end $$;

-- ---------------------------------------------------------------------------
-- Requests: clients asking for items
-- ---------------------------------------------------------------------------

create table public.requests (
  id               uuid primary key default gen_random_uuid(),
  item_id          uuid not null references public.items (id) on delete cascade,
  client_id        uuid not null default public.app_uid() references public.profiles (id) on delete cascade,
  method           text not null check (method in ('pickup', 'delivery')),
  preferred_date   date,
  preferred_time   text check (preferred_time in ('Morning', 'Afternoon', 'Evening')),
  delivery_address text,
  note             text check (length(note) <= 1000),
  status           text not null default 'requested' check (status in
                     ('requested', 'approved', 'scheduled', 'completed', 'declined', 'cancelled')),
  scheduled_at     timestamptz,
  staff_note       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index requests_client_idx on public.requests (client_id);
create index requests_item_idx on public.requests (item_id);
create unique index requests_one_open_per_item
  on public.requests (item_id, client_id)
  where status in ('requested', 'approved', 'scheduled');

create function public.requests_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_client_status text;
  v_item_status   text;
  v_open          int;
  v_limit         int;
begin
  if tg_op = 'INSERT' then
    if public.app_uid() is not null and not public.is_staff() then
      new.client_id := public.app_uid();
      new.status := 'requested';
      new.scheduled_at := null;
      new.staff_note := null;
      select client_status into v_client_status from public.profiles where id = public.app_uid();
      if v_client_status is distinct from 'approved' then
        raise exception 'Your account needs to be approved by ANM before you can request items.';
      end if;
    end if;

    select status into v_item_status from public.items where id = new.item_id;
    if v_item_status is distinct from 'available' then
      raise exception 'Sorry, this item is no longer available.';
    end if;

    v_limit := coalesce((select value::int from public.app_settings where key = 'max_open_requests'), 3);
    select count(*) into v_open from public.requests
      where client_id = new.client_id and status in ('requested', 'approved', 'scheduled');
    if v_open >= v_limit then
      raise exception 'You already have % open requests. Please wait until one is completed.', v_open;
    end if;

    if new.method = 'delivery' and coalesce(trim(new.delivery_address), '') = '' then
      raise exception 'Please give the address we should deliver to.';
    end if;
    return new;
  end if;

  if public.app_uid() is null or public.is_staff() then
    if new.status in ('approved', 'scheduled') and old.status = 'requested' then
      select status into v_item_status from public.items where id = new.item_id;
      if v_item_status is distinct from 'available' then
        raise exception 'This item is already reserved for another household.';
      end if;
    end if;
    return new;
  end if;

  -- A client can only cancel their own open request.
  if old.status not in ('requested', 'approved', 'scheduled') or new.status <> 'cancelled' then
    raise exception 'You can only cancel an open request.';
  end if;
  new := old;
  new.status := 'cancelled';
  return new;
end $$;

-- Keeps the item's status in step with its requests.
create function public.requests_sync_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = old.status then
    return null;
  end if;

  if new.status in ('approved', 'scheduled') then
    update public.items set status = 'reserved' where id = new.item_id and status = 'available';
    update public.requests
       set status = 'declined',
           staff_note = coalesce(staff_note, 'Sorry, this item has gone to another household.')
     where item_id = new.item_id and id <> new.id and status = 'requested';
  elsif new.status = 'completed' then
    update public.items set status = 'given', given_at = now() where id = new.item_id;
  elsif new.status in ('declined', 'cancelled') and old.status in ('approved', 'scheduled') then
    update public.items set status = 'available' where id = new.item_id and status = 'reserved';
  end if;
  return null;
end $$;

create trigger requests_guard before insert or update on public.requests
  for each row execute function public.requests_guard();
create trigger set_updated_at before update on public.requests
  for each row execute function public.set_updated_at();
create trigger requests_sync_item after update on public.requests
  for each row execute function public.requests_sync_item();

-- ===========================================================================
-- Website photos
-- ===========================================================================

-- Website photos that staff can change, starting with the photo behind the top of the home page.

-- Storage path of the home page top photo in the site photo store, or '' for the standard photo.
insert into public.app_settings (key, value) values ('hero_photo', '')
on conflict (key) do nothing;

-- The value must be empty or a path this site writes itself: hero/<name>.jpg
create function public.app_settings_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.key = 'hero_photo' and new.value <> '' and new.value !~ '^hero/[A-Za-z0-9-]+\.jpg$' then
    raise exception 'Please upload the photo again.';
  end if;
  return new;
end;
$$;

create trigger app_settings_guard before insert or update on public.app_settings
  for each row execute function public.app_settings_guard();

-- ===========================================================================
-- Client applications
-- ===========================================================================

-- Client applications: a family asks ANM for household items.
-- Adds the application details to profiles. A new account can carry an application in its
-- sign-up details, so it is saved even when the email still has to be confirmed.

alter table public.profiles
  add column address          text check (char_length(address) <= 300),
  add column adults           int  check (adults between 1 and 15),
  add column children         int  check (children between 0 and 15),
  add column children_ages    text check (char_length(children_ages) <= 120),
  add column language         text check (char_length(language) <= 60),
  add column interpreter      boolean not null default false,
  add column arrived_on       date,
  add column housing          text check (housing in ('hotel', 'temporary', 'new_home', 'settled', 'other')),
  add column moving_on        date,
  add column referral_org     text check (char_length(referral_org) <= 120),
  add column referral_contact text check (char_length(referral_contact) <= 160),
  add column needs            text[] not null default '{}' check (cardinality(needs) <= 12),
  add column needs_note       text check (char_length(needs_note) <= 1000),
  add column applied_at       timestamptz,
  add column privacy_consent_at timestamptz;

comment on column public.profiles.housing is
  'hotel: hotel or hostel; temporary: temporary housing; new_home: moving into a new home; settled: already in own home; other';

-- Household size follows the adults and children given in the application.
create function public.profiles_household_size() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.adults is not null then
    new.household_size := new.adults + coalesce(new.children, 0);
  end if;
  return new;
end $$;

create trigger profiles_household_size before insert or update on public.profiles
  for each row execute function public.profiles_household_size();

-- Applying needs the main details and agreement to the privacy notice.
create function public.profiles_application_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.client_status = 'pending' and (tg_op = 'INSERT' or old.client_status is distinct from 'pending') then
    if new.privacy_consent_at is null then
      raise exception 'Please agree to how we use your details.';
    end if;
    if coalesce(btrim(new.full_name), '') = '' or new.adults is null or coalesce(btrim(new.postcode), '') = ''
       or coalesce(btrim(new.phone), '') = '' then
      raise exception 'Please fill in your name, phone, postcode and the number of adults.';
    end if;
    -- The server sets the times, not the browser.
    new.applied_at := now();
    new.privacy_consent_at := now();
  end if;
  return new;
end $$;

create trigger profiles_application_guard before insert or update on public.profiles
  for each row execute function public.profiles_application_guard();

-- Sign-up: an application sent with the new account is saved straight away.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m jsonb := coalesce(new.meta, '{}'::jsonb);
  applying boolean := coalesce((m ->> 'apply')::boolean, false) and coalesce((m ->> 'privacy_consent')::boolean, false);
begin
  insert into public.profiles (
    id, full_name, email, phone, postcode,
    address, adults, children, children_ages, language, interpreter, arrived_on, housing, moving_on,
    referral_org, referral_contact, needs, needs_note, client_status, privacy_consent_at
  )
  values (
    new.id,
    coalesce(m ->> 'full_name', ''),
    new.email,
    m ->> 'phone',
    m ->> 'postcode',
    case when applying then m ->> 'address' end,
    case when applying then (m ->> 'adults')::int end,
    case when applying then coalesce((m ->> 'children')::int, 0) end,
    case when applying then m ->> 'children_ages' end,
    case when applying then m ->> 'language' end,
    applying and coalesce((m ->> 'interpreter')::boolean, false),
    case when applying then (m ->> 'arrived_on')::date end,
    case when applying then m ->> 'housing' end,
    case when applying then (m ->> 'moving_on')::date end,
    case when applying then m ->> 'referral_org' end,
    case when applying then m ->> 'referral_contact' end,
    case when applying and jsonb_typeof(m -> 'needs') = 'array'
      then array(select jsonb_array_elements_text(m -> 'needs')) else '{}' end,
    case when applying then m ->> 'needs_note' end,
    case when applying then 'pending' else 'none' end,
    case when applying then now() end
  );
  return new;
end $$;
