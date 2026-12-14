# Switching on donations, inventory and requests

The website's donation system runs on **Supabase**, a hosted database with sign-in and photo storage. The free plan is enough to start. Until the steps below are done, the donation pages show a "not switched on yet" message and everything else works as normal.

Setup takes about 20 minutes.

## 1. Create the Supabase project

1. Go to https://supabase.com and sign up. Use an ANM email address that more than one person can reach.
2. Click **New project**:
   - **Name:** `allnation`
   - **Database password:** generate one and store it in ANM's password manager. It is not needed day to day.
   - **Region:** **West EU (London)**, so data stays in the UK.
3. Wait a minute or two for the project to start.

## 2. Create the database

1. In the project, open **SQL Editor** → **New query**.
2. Open `supabase/migrations/20261213220000_donations.sql` from this repository. Copy all of it, paste it into the editor and click **Run**.
3. You should see "Success. No rows returned".
4. Do the same with `supabase/migrations/20261214200000_site_photos.sql`.
5. Do the same with `supabase/migrations/20261214210000_client_applications.sql`.

This creates the tables, the security rules, the private photo store for donated items, the public store for website photos, and the client application details.

## 3. Sign-in settings

Open **Authentication** → **URL Configuration**:

- **Site URL:** the address of the live site, e.g. `https://jbwalu.github.io/allnation/`
- **Redirect URLs:** add `https://jbwalu.github.io/allnation/account.html`

Leave **Confirm email** switched on (Authentication → Providers → Email). New users then have to click a link in an email before they can sign in.

Donors can offer items without an account. For that, turn on **Authentication** → **Sign In / Providers** → **Allow anonymous sign-ins**, and save. The donate page then gives each guest donor a temporary sign-in that ends as soon as the offer is sent. Supabase limits these to 30 an hour from one internet address, which keeps out most automated spam. Guest sign-ins can't ask to receive items, and they don't appear in the staff People list.

Supabase's built-in email sender only sends a few emails an hour, which is fine for testing. Before launch, set up your own sender under **Authentication** → **Emails** → **SMTP Settings**. A free Brevo account works, or a Microsoft 365 mailbox.

## 4. Connect the website

1. Open **Project Settings** → **API Keys**. Copy the **Project URL** and the **publishable** key (labelled `anon` on older projects).
2. Put them in `js/config.js`:

   ```js
   window.ANM_CONFIG = {
     supabaseUrl: "https://xxxxxxxx.supabase.co",
     supabaseKey: "sb_publishable_..."
   };
   ```

3. Commit and push. The publishable key is designed to be public, because the database rules decide what each visitor can do.
4. **Never** put the `service_role` or `secret` key in the website or in GitHub.

## 5. Make the first staff account

1. On the live site, open **My account** → **Create an account** and register with your own email.
2. Back in Supabase, open **SQL Editor** and run, using that email:

   ```sql
   update public.profiles set role = 'staff' where email = 'you@example.org';
   ```

3. Sign out and back in. A **Staff** link appears in the menu. From then on, staff can give other people staff access on the Staff page, under **People**.

## 6. Settings you can change

In **Table Editor** → `app_settings`:

| key | default | meaning |
| --- | --- | --- |
| `max_open_requests` | `3` | How many open requests one household can have at once |
| `delivery_area` | `Belfast area` | Shown to clients when they choose delivery |

The list of accepted and refused items is on `donate.html`. The item categories are in `js/app.js` and in the database file, and must match in both places.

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

## Limits of the free plan

The free plan includes a small database and 1 GB of photo storage. That is plenty, because photos are shrunk before upload. Free projects are paused after a period of no activity. Check Supabase's current plan limits, and move to the paid plan if the site becomes busy or must never pause.

## Testing (for developers)

With Docker installed:

```bash
npx supabase start
npx supabase db reset
cd tests && npm install
ANON=<anon key printed by supabase start> npm test
```

The tests sign up a donor, clients and staff, then check every rule: who can see what, what each person can change, and the automatic status changes.
