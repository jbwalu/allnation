<?php

namespace App\Http\Controllers;

use App\Http\Middleware\SetDatabaseUser;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;

// Accounts: sign up, sign in and out, guest sign-in for one donation offer, and passwords.
class AuthController extends Controller
{
    // Sign-up details the profile trigger may read (see handle_new_user in database/sql/anm.sql).
    private const META = [
        'full_name', 'phone', 'postcode', 'apply', 'privacy_consent', 'address', 'adults', 'children',
        'children_ages', 'language', 'interpreter', 'arrived_on', 'housing', 'moving_on',
        'referral_org', 'referral_contact', 'needs', 'needs_note',
    ];

    public function session(Request $request): JsonResponse
    {
        return self::sessionResponse($request->user());
    }

    public function signUp(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => 'required|email:rfc|max:254',
            'password' => 'required|string|min:8|max:200',
            'data' => 'nullable|array',
        ]);
        $email = Str::lower(trim($data['email']));
        if (User::where('email', $email)->exists()) {
            return DataController::error('User already registered', 'user_already_exists', 422);
        }
        $meta = array_intersect_key($data['data'] ?? [], array_flip(self::META));

        try {
            $user = DB::transaction(function () use ($email, $data, $meta) {
                // The server creates the account and profile itself, so the database trusts this step.
                SetDatabaseUser::set(null);
                $user = User::create(['email' => $email, 'password' => $data['password'], 'meta' => $meta]);
                $user->forceFill(['meta' => null])->save();

                return $user;
            });
        } catch (QueryException $e) {
            return DataController::databaseError($e);
        } finally {
            SetDatabaseUser::set(SetDatabaseUser::NOBODY);
        }

        return $this->startSession($request, $user);
    }

    public function signIn(Request $request): JsonResponse
    {
        $data = $request->validate(['email' => 'required|string|max:254', 'password' => 'required|string|max:200']);
        $ok = Auth::attempt(['email' => Str::lower(trim($data['email'])), 'password' => $data['password'], 'is_anonymous' => false]);
        if (! $ok) {
            return DataController::error('Invalid login credentials', 'invalid_credentials', 400);
        }
        $request->session()->regenerate();

        return self::sessionResponse(Auth::user());
    }

    // A guest who offers an item gets a temporary account just for that offer.
    public function signInAnonymously(Request $request): JsonResponse
    {
        try {
            $user = DB::transaction(function () {
                SetDatabaseUser::set(null);

                return User::create(['is_anonymous' => true]);
            });
        } finally {
            SetDatabaseUser::set(SetDatabaseUser::NOBODY);
        }

        return $this->startSession($request, $user);
    }

    public function signOut(Request $request): JsonResponse
    {
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return self::sessionResponse(null);
    }

    // Sends a reset link; the answer is the same whether or not the email has an account.
    public function recover(Request $request): JsonResponse
    {
        $data = $request->validate(['email' => 'required|email:rfc|max:254']);
        Password::sendResetLink(['email' => Str::lower(trim($data['email'])), 'is_anonymous' => false]);

        return response()->json(['data' => (object) [], 'error' => null]);
    }

    // A new password, either from a reset link (token and email) or for the signed-in account.
    public function updatePassword(Request $request): JsonResponse
    {
        $data = $request->validate([
            'password' => 'required|string|min:8|max:200',
            'token' => 'nullable|string|max:200',
            'email' => 'nullable|required_with:token|email:rfc|max:254',
        ]);

        if (! empty($data['token'])) {
            $user = null;
            $status = Password::reset(
                ['email' => Str::lower(trim($data['email'])), 'password' => $data['password'], 'token' => $data['token']],
                function (User $u, string $password) use (&$user) {
                    $u->forceFill(['password' => $password, 'remember_token' => Str::random(60)])->save();
                    $user = $u;
                },
            );
            if ($status !== Password::PASSWORD_RESET) {
                return DataController::error('This reset link has expired or was already used. Please ask for a new one.', 'otp_expired', 400);
            }

            return $this->startSession($request, $user);
        }

        $user = $request->user();
        if (! $user || $user->is_anonymous) {
            return DataController::error('Please sign in.', 'not_signed_in', 401);
        }
        $user->forceFill(['password' => $data['password']])->save();

        return self::sessionResponse($user);
    }

    private function startSession(Request $request, User $user): JsonResponse
    {
        Auth::login($user);
        $request->session()->regenerate();

        return self::sessionResponse($user);
    }

    private static function sessionResponse(?User $user): JsonResponse
    {
        return response()->json([
            'data' => ['session' => $user ? ['user' => $user->toClient()] : null, 'user' => $user?->toClient()],
            'error' => null,
        ]);
    }
}
