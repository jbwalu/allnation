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
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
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
