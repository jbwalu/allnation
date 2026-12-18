<?php

namespace App\Support;

// Who may read and change which records. These are the same rules the website had before,
// written as SQL conditions. public.app_uid() and public.is_staff() read the signed-in account
// that App\Http\Middleware\SetDatabaseUser puts on the database connection.
final class Access
{
    private const OWN_OR_STAFF = '(%s = public.app_uid() or public.is_staff())';

    // table => [primary key, read, insert, update, delete]; null means not allowed.
    public const TABLES = [
        'app_settings' => [
            'key' => 'key',
            'select' => 'true',
            'insert' => null,
            'update' => 'public.is_staff()',
            'delete' => null,
        ],
        'profiles' => [
            'key' => 'id',
            'select' => "(profiles.id = public.app_uid() or public.is_staff())",
            'insert' => null,
            'update' => "(profiles.id = public.app_uid() or public.is_staff())",
            'delete' => null,
        ],
        'offers' => [
            'key' => 'id',
            'select' => "(offers.donor_id = public.app_uid() or public.is_staff())",
            'insert' => "(offers.donor_id = public.app_uid() or public.is_staff())",
            'update' => "(offers.donor_id = public.app_uid() or public.is_staff())",
            'delete' => 'public.is_staff()',
        ],
        // Anyone can browse available items; clients also see items they have asked for.
        'items' => [
            'key' => 'id',
            'select' => "(items.status = 'available' or public.is_staff() or exists (select 1 from public.requests r where r.item_id = items.id and r.client_id = public.app_uid()))",
            'insert' => 'public.is_staff()',
            'update' => 'public.is_staff()',
            'delete' => 'public.is_staff()',
        ],
        'requests' => [
            'key' => 'id',
            'select' => "(requests.client_id = public.app_uid() or public.is_staff())",
            'insert' => "(requests.client_id = public.app_uid() or public.is_staff())",
            'update' => "(requests.client_id = public.app_uid() or public.is_staff())",
            'delete' => null,
        ],
    ];

    // Linked records a page may ask for with a read: table => [linked table => column holding its id].
    public const LINKS = [
        'requests' => ['items' => 'item_id', 'profiles' => 'client_id'],
        'offers' => ['profiles' => 'donor_id'],
    ];

    public static function rule(string $table, string $action): ?string
    {
        return self::TABLES[$table][$action] ?? null;
    }
}
