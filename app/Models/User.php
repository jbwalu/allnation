<?php

namespace App\Models;

use Illuminate\Auth\Passwords\CanResetPassword;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

class User extends Authenticatable
{
    use CanResetPassword, HasUuids, Notifiable;

    protected $fillable = ['email', 'password', 'is_anonymous', 'meta'];

    protected $hidden = ['password', 'remember_token', 'meta'];

    protected function casts(): array
    {
        return [
            'password' => 'hashed',
            'is_anonymous' => 'boolean',
            'meta' => 'array',
        ];
    }

    // What the website's pages see of an account.
    public function toClient(): array
    {
        return ['id' => $this->id, 'email' => $this->email, 'is_anonymous' => (bool) $this->is_anonymous];
    }
}
