<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

// Tells the database who is signed in for this request, so its rules (public.app_uid(),
// public.is_staff() and the triggers) apply to them.
class SetDatabaseUser
{
    public const NOBODY = '00000000-0000-0000-0000-000000000000';

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        // Visitors who are not signed in get an id that matches no account, never the trusted empty one.
        self::set($user?->id ?? self::NOBODY, (bool) $user?->is_anonymous);

        return $next($request);
    }

    // An empty id means the server itself, which the rules trust (used while creating an account).
    public static function set(?string $id, bool $anonymous = false): void
    {
        DB::selectOne(
            "select set_config('anm.uid', ?, false), set_config('anm.anon', ?, false)",
            [$id ?? '', $anonymous ? '1' : '0'],
        );
    }
}
