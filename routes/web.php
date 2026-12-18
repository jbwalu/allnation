<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\DataController;
use App\Http\Controllers\FileController;
use Illuminate\Support\Facades\Route;

// The pages are plain files in public/; nginx serves them directly. "/" reaches PHP, so send the home page.
Route::get('/', fn () => response()->file(public_path('index.html'), ['Cache-Control' => 'no-cache']));

Route::prefix('api')->group(function () {
    Route::get('auth/session', [AuthController::class, 'session']);
    Route::middleware('throttle:auth')->group(function () {
        Route::post('auth/signup', [AuthController::class, 'signUp']);
        Route::post('auth/signin', [AuthController::class, 'signIn']);
        Route::post('auth/recover', [AuthController::class, 'recover']);
        Route::post('auth/password', [AuthController::class, 'updatePassword']);
    });
    Route::post('auth/anonymous', [AuthController::class, 'signInAnonymously'])->middleware('throttle:guest-signin');
    Route::post('auth/signout', [AuthController::class, 'signOut']);

    Route::post('db', [DataController::class, 'query'])->middleware('throttle:api');
    Route::post('rpc/receive_offer', [DataController::class, 'receiveOffer']);

    Route::post('files/photos/sign', [FileController::class, 'sign'])->middleware('throttle:api');
    Route::post('files/{bucket}/upload', [FileController::class, 'upload'])->whereIn('bucket', ['photos', 'site'])->middleware('throttle:uploads');
    Route::post('files/{bucket}/remove', [FileController::class, 'remove'])->whereIn('bucket', ['photos', 'site']);
});

Route::get('files/photos/{path}', [FileController::class, 'photo'])->where('path', '.*')->middleware('signed:relative')->name('photo');
Route::get('files/site/{path}', [FileController::class, 'site'])->where('path', '.*');
