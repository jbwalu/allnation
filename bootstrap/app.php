<?php

use App\Http\Middleware\SetDatabaseUser;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->web(append: [SetDatabaseUser::class]);
        // Records are saved exactly as the pages send them (an empty text stays empty, not null).
        $middleware->convertEmptyStringsToNull(except: [fn (Request $r) => $r->is('api/*')]);
        $middleware->trimStrings(except: [fn (Request $r) => $r->is('api/*')]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
