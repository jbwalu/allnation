-- Website photos that staff can change, starting with the photo behind the top of the home page.

-- Storage path of the home page top photo in the "site" bucket, or '' for the standard photo.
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

-- Public bucket: anyone may view these photos, only staff may add or remove them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site', 'site', true, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

create policy "site photos staff upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'site' and public.is_staff());

create policy "site photos staff delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'site' and public.is_staff());

-- Removing a file also needs read access to its record.
create policy "site photos staff read" on storage.objects
  for select to authenticated
  using (bucket_id = 'site' and public.is_staff());
