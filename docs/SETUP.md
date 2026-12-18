# Running the website on the server

The website runs on ANM's server at `/var/www/anministries`: plain pages for visitors, and a small PHP (Laravel) program with a PostgreSQL database for accounts, donation offers, stock, requests and photos.

## How it goes live

Every change to the main branch on GitHub is tested and then put live by `.github/workflows/deploy.yml`:

1. The access checks in `tests/rules/` run against a fresh test database. If any fails, nothing is deployed.
2. The files are copied to `releases/<commit>/` on the server, as the site user, which can only write in `/var/www/anministries`.
3. `shared/.env` and `shared/storage` are linked into the release.
4. `composer install --no-dev`, then `php artisan key:generate` (only on the first deploy, when `APP_KEY` is empty), `php artisan migrate --force` and the config, route and event caches.
5. Only if all of that worked, `current` is switched to the new release with `ln -sfn`. The last 5 releases are kept.

The server steps are in `deploy/remote.sh`. A deploy can also be started by hand: GitHub → Actions → Test and deploy → Run workflow.

### What the server needs (set up by the server admin)

| Item | Where |
| --- | --- |
| Repository secrets `SERVER_HOST`, `SERVER_USER` (`site-anministries`), `SERVER_SSH_KEY` (and `SERVER_PORT` if not 22) | GitHub → Settings → Secrets and variables → Actions |
| PHP 8.3 with `pdo_pgsql`, `mbstring` and `fileinfo`, and Composer | Server |
| `shared/.env` with the database details | `/var/www/anministries/shared/.env` (start from `.env.example`) |
| nginx serving `current/public` through `/run/php/anministries.sock`, with https | Server admin |

Settings in `shared/.env` to check:

| Setting | Value |
| --- | --- |
| `APP_ENV` / `APP_DEBUG` | `production` / `false` |
| `APP_URL` | The site address, for example `https://<site address>` (used in password reset emails) |
| `SESSION_SECURE_COOKIE` | `true` once the site is on https |
| `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS` | An email account that can send, so "Forgotten your password?" emails arrive. With `MAIL_MAILER=log` they are only written to the log |

Photos (item photos and the home page photo) are kept in `shared/storage/app/private`. Back up that folder together with the database.

After a deploy the server admin may need to reload PHP-FPM if the server caches old files (the site user cannot do this). If nginx passes `$realpath_root` as the script path, no reload is needed.

### Going back to an earlier release

On the server, as the site user:

```bash
ls -t /var/www/anministries/releases
```

```bash
ln -sfn /var/www/anministries/releases/<commit> /var/www/anministries/current
```

Database changes are not undone by this.

## Make the first staff account

1. Create an account on the website (Sign in → Create an account).
2. On the server, as the site user:

   ```bash
   cd /var/www/anministries/current && php artisan anm:staff you@example.org
   ```

3. Sign out and back in. A **Staff** link appears in the menu. From then on, staff can give other people staff access on the Staff page, under **People**.

Guests who offer an item without an account get a temporary sign-in. `php artisan anm:prune-guests` removes old ones whose offers are finished.

## Settings you can change

In the database table `app_settings`:

| key | default | meaning |
| --- | --- | --- |
| `max_open_requests` | `3` | How many open requests one household can have at once |
| `delivery_area` | `Belfast area` | Shown to clients when they choose delivery |
| `hero_photo` | empty | The home page top photo; staff change it on Staff → Website |

The list of accepted and refused items is on `public/donate.html`. The item categories are in `public/js/app.js` and in `database/sql/anm.sql`, and must match in both places.

## How it works

| Who | What they do | Where |
| --- | --- | --- |
| Donor | Offers an item with photos, name and phone, and chooses collection or drop-off. No account needed; with an account they can follow the offer | Donate items |
| Staff | Accept or decline the offer, book a collection time, mark it received (it gets a reference such as ANM-0012) | Staff → Donation offers |
| Person who needs items | Fills in one application: their details, household, housing, who referred them, what they need, and agreement to the privacy notice. It creates their account at the same time | Apply for items |
| Staff | Read the full application, then approve the household (it gets a reference such as H-0004) or decline | Staff → People |
| Client | Browses available items and requests one for pickup or delivery | Available items |
| Staff | Approve and book a time, then mark it completed when handed over | Staff → Client requests |
| Staff | See every collection, pickup and delivery by day | Staff → Schedule |
| Staff | View stock, storage locations, add walk-in donations, download a CSV | Staff → Inventory |
| Staff | Monthly items in and out, households helped | Staff → Reports |
| Staff | Change the photo behind the top of the home page | Staff → Website |

These things happen automatically:
- When a request is approved, the item is reserved and other households' requests for it are declined.
- If a request is cancelled, the item goes back on the list.
- When a request is completed, the item is recorded as given out.

## Privacy

- Visitors who are not signed in can only see available items and their photos.
- Donors and clients see only their own offers and requests. Addresses and phone numbers are visible to staff only.
- Keep client records to what is needed. Add a privacy notice to the site explaining what you collect and why, and agree how long you keep requests, for example 2 years.

- Every request is checked on the server: the rules for who may read and change each record are in `app/Support/Access.php`, and the rules for each change (statuses, approvals, required details) are database triggers in `database/sql/anm.sql`.

## Code layout

| Path | What it is |
| --- | --- |
| `public/` | The pages, styles, scripts and images, served directly by nginx |
| `public/js/anm-client.js` | The pages' connection to the server: accounts, records, photos |
| `routes/web.php` | The server addresses (`/api/...` and `/files/...`) |
| `app/Http/Controllers/` | Sign-in, records and photos |
| `app/Support/Access.php` | Who may read and change which records |
| `database/sql/anm.sql` | Tables and the rules every change must pass |
| `database/migrations/` | Run by `php artisan migrate`; the last one loads `anm.sql` |
| `deploy/remote.sh` | The install steps run on the server |
| `tests/rules/` | Checks of every rule through the pages' own client |

## Running it on your own computer

Needs PHP 8.3 (with `pdo_pgsql`), Composer, PostgreSQL and Node.js 22 (for the tests).

```bash
composer install
```

```bash
cp .env.example .env
```

Fill in the `DB_` settings in `.env` for an empty local database, then:

```bash
php artisan key:generate
```

```bash
php artisan migrate
```

```bash
php artisan serve
```

Then visit http://localhost:8000.

## Testing

With an empty test database `anministries_test` that your database user owns:

```bash
PGHOST=127.0.0.1 PGUSER=anministries PGPASSWORD=yourpassword bash tests/rules/run.sh
```

The test empties that database, starts the site, then signs up donors, clients, a guest and staff through the pages' own client and checks every rule: who can see what, what each person can change, the automatic status changes, photo links and passwords. GitHub runs the same test before every deploy.
