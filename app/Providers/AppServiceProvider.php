<?php

namespace App\Providers;

use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void {}

    public function boot(): void
    {
        // The reset email links to the account page, which asks for the new password.
        ResetPassword::createUrlUsing(fn ($user, string $token) => url('/account.html').'?'.http_build_query([
            'reset' => $token,
            'email' => $user->getEmailForPasswordReset(),
        ]));

        RateLimiter::for('auth', fn (Request $r) => [
            Limit::perMinute(10)->by('auth:'.$r->ip().'|'.strtolower((string) $r->input('email'))),
            Limit::perMinute(30)->by('auth-ip:'.$r->ip()),
        ]);
        RateLimiter::for('guest-signin', fn (Request $r) => Limit::perHour(30)->by($r->ip()));
        RateLimiter::for('api', fn (Request $r) => Limit::perMinute(300)->by($r->user()?->id ?: $r->ip()));
        RateLimiter::for('uploads', fn (Request $r) => Limit::perMinute(40)->by($r->user()?->id ?: $r->ip()));
    }
}
