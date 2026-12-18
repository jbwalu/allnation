<?php

namespace App\Support;

use RuntimeException;

// A request the server will not carry out, with the short code the website's pages expect.
final class ClientError extends RuntimeException
{
    public function __construct(string $message, public string $sqlState = 'PGRST100', public int $status = 400)
    {
        parent::__construct($message);
    }
}
