<?php

use App\Models\User;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

// Gives an existing account staff access (or takes it away with --remove).
// The first staff member is set up this way; after that, staff can do it on the Staff page.
Artisan::command('anm:staff {email} {--remove}', function (string $email) {
    $user = User::where('email', Str::lower(trim($email)))->where('is_anonymous', false)->first();
    if (! $user) {
        $this->error('No account with that email. Ask the person to create one on the website first.');

        return 1;
    }
    DB::update('update public.profiles set role = ? where id = ?', [$this->option('remove') ? 'member' : 'staff', $user->id]);
    $this->info($this->option('remove') ? "$email is no longer staff." : "$email is now staff.");

    return 0;
})->purpose('Give an account staff access');

// Removes temporary guest sign-ins older than a day whose offers have been dealt with or never sent.
Artisan::command('anm:prune-guests', function () {
    $n = DB::delete("delete from public.users u where u.is_anonymous and u.created_at < now() - interval '1 day'
        and not exists (select 1 from public.offers o where o.donor_id = u.id and o.status in ('submitted', 'accepted', 'scheduled'))");
    $this->info("Removed $n guest sign-ins.");
})->purpose('Remove old guest sign-ins');
