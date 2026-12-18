<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Symfony\Component\HttpFoundation\Response;

// Photos, kept in storage/app/private (shared between releases on the server).
//  - "photos": item photos. Private: each account uploads into its own folder; the owner, staff
//    and anyone who may see an item using the photo can view it through a short-lived link.
//  - "site": website photos such as the home page top photo. Anyone can view; only staff change them.
class FileController extends Controller
{
    private const MAX_BYTES = 5 * 1024 * 1024;

    private const BUCKETS = [
        'photos' => ['types' => ['image/jpeg', 'image/png', 'image/webp'], 'path' => '#^[0-9a-f-]{36}/[A-Za-z0-9-]{1,64}\.(jpg|jpeg|png|webp)$#'],
        'site' => ['types' => ['image/jpeg'], 'path' => '#^hero/[A-Za-z0-9-]{1,64}\.jpg$#'],
    ];

    public function upload(Request $request, string $bucket): JsonResponse
    {
        $path = (string) $request->input('path');
        $file = $request->file('file');
        if (! $this->validPath($bucket, $path)) {
            return DataController::error('That file name is not allowed.', 'InvalidKey', 400);
        }
        if (! $this->mayWrite($request, $bucket, $path)) {
            return DataController::error('new row violates row-level security policy', '403', 403);
        }
        if (! $file || ! $file->isValid() || $file->getSize() > self::MAX_BYTES) {
            return DataController::error('The photo is too large. Please use one under 5 MB.', '413', 413);
        }
        $type = (new \finfo(FILEINFO_MIME_TYPE))->file($file->getRealPath());
        if (! in_array($type, self::BUCKETS[$bucket]['types'], true)) {
            return DataController::error('Please use a JPEG, PNG or WebP photo.', '415', 415);
        }
        $disk = Storage::disk('local');
        $stored = "$bucket/$path";
        if ($disk->exists($stored)) {
            return DataController::error('The resource already exists', '409', 409);
        }
        $disk->putFileAs(dirname($stored), $file, basename($stored));

        return response()->json(['data' => ['path' => $path], 'error' => null]);
    }

    public function remove(Request $request, string $bucket): JsonResponse
    {
        $paths = $request->validate(['paths' => 'required|array|max:50', 'paths.*' => 'string'])['paths'];
        $removed = [];
        foreach ($paths as $path) {
            if ($this->validPath($bucket, $path) && $this->mayWrite($request, $bucket, $path)
                && Storage::disk('local')->delete("$bucket/$path")) {
                $removed[] = ['name' => $path];
            }
        }

        return response()->json(['data' => $removed, 'error' => null]);
    }

    // Short-lived links to private photos the account may see.
    public function sign(Request $request): JsonResponse
    {
        $data = $request->validate([
            'paths' => 'required|array|max:200',
            'paths.*' => 'string',
            'expiresIn' => 'nullable|integer|min:60|max:86400',
        ]);
        $until = now()->addSeconds($data['expiresIn'] ?? 3600);
        $out = [];
        foreach ($data['paths'] as $path) {
            $ok = $this->validPath('photos', $path) && $this->mayView($request, $path);
            $out[] = [
                'path' => $path,
                'signedUrl' => $ok ? URL::temporarySignedRoute('photo', $until, ['path' => $path], absolute: false) : null,
                'error' => $ok ? null : 'Object not found',
            ];
        }

        return response()->json(['data' => $out, 'error' => null]);
    }

    public function photo(string $path): Response
    {
        return $this->serve('photos', $path, 'private, max-age=3600');
    }

    public function site(string $path): Response
    {
        return $this->serve('site', $path, 'public, max-age=86400');
    }

    private function serve(string $bucket, string $path, string $cache): Response
    {
        $disk = Storage::disk('local');
        abort_unless($this->validPath($bucket, $path) && $disk->exists("$bucket/$path"), 404);

        return response()->file($disk->path("$bucket/$path"), [
            'Cache-Control' => $cache,
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    private function validPath(string $bucket, string $path): bool
    {
        return isset(self::BUCKETS[$bucket]) && preg_match(self::BUCKETS[$bucket]['path'], $path) === 1;
    }

    private function mayWrite(Request $request, string $bucket, string $path): bool
    {
        $user = $request->user();
        if (! $user) {
            return false;
        }
        if ($bucket === 'photos' && str_starts_with($path, $user->id.'/')) {
            return true;
        }

        return $this->isStaff();
    }

    private function mayView(Request $request, string $path): bool
    {
        $user = $request->user();
        if ($user && str_starts_with($path, $user->id.'/')) {
            return true;
        }

        // Staff, or an item this visitor may see that uses the photo (same rule as reading items).
        return (bool) DB::selectOne(
            "select public.is_staff() or exists (select 1 from public.items as items where ? = any (items.photos) and "
            .\App\Support\Access::rule('items', 'select').') as ok',
            [$path],
        )->ok;
    }

    private function isStaff(): bool
    {
        return (bool) DB::selectOne('select public.is_staff() as ok')->ok;
    }
}
