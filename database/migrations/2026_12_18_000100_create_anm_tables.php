<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    // Profiles, offers, items, requests and settings, with the rules that guard every change.
    public function up(): void
    {
        DB::unprepared(file_get_contents(database_path('sql/anm.sql')));
    }

    public function down(): void
    {
        DB::unprepared(<<<'SQL'
            drop table if exists public.requests, public.items, public.offers, public.profiles, public.app_settings cascade;
            drop sequence if exists public.household_ref_seq, public.item_ref_seq;
            drop trigger if exists on_auth_user_created on public.users;
            do $$ declare r record; begin
              for r in select oid::regprocedure as f from pg_proc where pronamespace = 'public'::regnamespace loop
                execute 'drop function if exists ' || r.f || ' cascade';
              end loop;
            end $$;
        SQL);
    }
};
