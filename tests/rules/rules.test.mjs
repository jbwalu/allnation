// Checks who may read and change what, through the website's own client (public/js/anm-client.js)
// against a running server. Start it with tests/rules/run.sh (see docs/SETUP.md, "Testing").
import { execSync } from 'node:child_process';
import { createClient } from './client.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:8780';
const sql = (q) => execSync(`psql -tAc "${q.replace(/"/g, '\\"')}"`).toString().trim();

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok  ', msg); } else { fail++; console.log('  FAIL', msg); } };

async function user(email, meta = {}) {
  const c = createClient(BASE);
  const { error } = await c.auth.signUp({ email, password: 'Passw0rd!long', options: { data: meta } });
  if (error) throw error;
  return c;
}
const uid = async (c) => (await c.auth.getSession()).data.session.user.id;
const png = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' });

const run = Date.now();
const donor = await user(`donor${run}@example.com`, { full_name: 'Dana Donor', phone: '0700' });
const client = await user(`client${run}@example.com`, { full_name: 'Cal Client' });
const client2 = await user(`client2${run}@example.com`, { full_name: 'Cara Client' });
const staff = await user(`staff${run}@example.com`, { full_name: 'Sam Staff' });
const anon = createClient(BASE);
const [donorId, clientId, client2Id, staffId] = await Promise.all([donor, client, client2, staff].map(uid));
sql(`update public.profiles set role='staff' where id='${staffId}'`);

console.log('Profiles');
let r = await donor.from('profiles').select('*').single();
ok(r.data?.full_name === 'Dana Donor' && r.data.phone === '0700', 'profile created from sign-up details');
r = await donor.from('profiles').select('id');
ok(r.data.length === 1, 'member sees only own profile');
r = await donor.from('profiles').update({ role: 'staff' }).eq('id', donorId);
ok(!!r.error, 'member cannot make themselves staff');
r = await client.from('profiles').update({ client_status: 'approved' }).eq('id', clientId);
ok(!!r.error, 'member cannot approve themselves');
r = await client.from('profiles').update({ client_status: 'pending', household_size: 4 }).eq('id', clientId);
ok(!!r.error, 'applying needs the application details: ' + r.error?.message);
r = await client.from('profiles').update({ client_status: 'pending', adults: 2, children: 2, phone: '07700 900000', postcode: 'BT1 1AA',
  housing: 'temporary', needs: ['beds'] }).eq('id', clientId);
ok(!!r.error, 'applying needs agreement to the privacy notice');
r = await client.from('profiles').update({ client_status: 'pending', adults: 2, children: 2, phone: '07700 900000', postcode: 'BT1 1AA',
  housing: 'temporary', needs: ['beds'], privacy_consent_at: '2000-01-01T00:00:00Z' }).eq('id', clientId).select().single();
ok(!r.error, 'member can apply to become a client');
ok(r.data?.household_size === 4, 'household size follows adults and children');
ok(r.data?.applied_at && new Date(r.data.privacy_consent_at).getFullYear() > 2000, 'server sets the application and consent times');
r = await client.from('profiles').update({ housing: 'mansion' }).eq('id', clientId);
ok(!!r.error, 'housing must be one of the listed answers');
r = await staff.from('profiles').select('id');
ok(r.data.length >= 4, 'staff see all profiles');
r = await staff.from('profiles').update({ client_status: 'approved' }).eq('id', clientId).select().single();
ok(r.data?.household_ref?.startsWith('H-'), 'staff approve client; household ref assigned: ' + r.data?.household_ref);
await staff.from('profiles').update({ client_status: 'approved' }).eq('id', client2Id);

console.log('Applying with a new account');
const applicant = await user(`applicant${run}@example.com`, { full_name: 'Ana Applicant', phone: '07700 900111', postcode: 'BT12 4HQ',
  apply: true, privacy_consent: true, adults: 1, children: 3, children_ages: '2, 5, 9', housing: 'hotel', language: 'Arabic',
  interpreter: true, arrived_on: '2026-10-01', needs: ['beds', 'kitchen'], needs_note: 'Third floor, no lift' });
r = await applicant.from('profiles').select('*').single();
ok(r.data?.client_status === 'pending' && r.data.household_size === 4 && r.data.needs.length === 2 && r.data.interpreter === true,
  'sign-up with an application saves it and waits for approval');
ok(!!r.data?.applied_at && !!r.data?.privacy_consent_at, 'application and consent times are recorded');
const noConsent = await user(`noconsent${run}@example.com`, { full_name: 'No Consent', apply: true, adults: 2, phone: '1', postcode: 'BT1 1AA' });
r = await noConsent.from('profiles').select('client_status,adults').single();
ok(r.data?.client_status === 'none' && r.data.adults === null, 'no application is saved without agreement to the privacy notice');
const forged = await user(`forged${run}@example.com`, { full_name: 'Forged', apply: true, privacy_consent: true, adults: 2, phone: '07700 900222',
  postcode: 'BT1 1AA', client_status: 'approved', household_ref: 'H-9999', role: 'staff' });
r = await forged.from('profiles').select('client_status,household_ref,role').single();
ok(r.data?.client_status === 'pending' && r.data.household_ref === null && r.data.role === 'member', 'sign-up details cannot approve or make staff');

console.log('Photos');
const path = `${donorId}/sofa.png`;
r = await donor.storage.from('photos').upload(path, png, { contentType: 'image/png' });
ok(!r.error, 'donor uploads photo to own folder');
r = await donor.storage.from('photos').upload(`${clientId}/x.png`, png, { contentType: 'image/png' });
ok(!!r.error, 'donor cannot upload into another folder');
r = await anon.storage.from('photos').upload(`x/x.png`, png, { contentType: 'image/png' });
ok(!!r.error, 'visitor cannot upload');
r = await anon.storage.from('photos').createSignedUrl(path, 60);
ok(!!r.error, 'visitor cannot see photo of an offer not yet in stock');
r = await staff.storage.from('photos').createSignedUrl(path, 60);
ok(!r.error, 'staff can see offer photos');

console.log('Offers');
r = await donor.from('offers').insert({ category: 'Furniture', title: 'Grey sofa', condition: 'Good', method: 'collection', photos: [path] }).select();
ok(!!r.error && /address/.test(r.error.message), 'collection without address rejected: ' + r.error?.message);
r = await donor.from('offers').insert({ category: 'Furniture', title: 'Grey sofa', condition: 'Good', method: 'collection', address: '1 Test St', postcode: 'BT1 1AA', photos: [path], status: 'received' }).select().single();
ok(!r.error && r.data.status === 'submitted', 'donor offer saved, status forced to submitted');
const offerId = r.data.id;
r = await client.from('offers').select('*');
ok(r.data.length === 0, 'other members cannot see the offer (address stays private)');
r = await anon.from('offers').select('*');
ok((r.data ?? []).length === 0, 'visitors cannot see offers');
r = await donor.from('offers').update({ status: 'accepted' }).eq('id', offerId).select();
ok(!!r.error, 'donor cannot accept own offer');
r = await donor.rpc('receive_offer', { p_offer: offerId });
ok(!!r.error, 'donor cannot receive offer into stock');
r = await staff.from('offers').update({ status: 'scheduled', scheduled_at: new Date(Date.now() + 864e5).toISOString() }).eq('id', offerId).select().single();
ok(r.data?.status === 'scheduled', 'staff schedule the collection');
r = await staff.rpc('receive_offer', { p_offer: offerId, p_location: 'Store room A' });
ok(r.data?.ref?.startsWith('ANM-'), 'staff receive offer -> item ' + r.data?.ref);
const itemId = r.data.id;
r = await donor.from('offers').select('status').eq('id', offerId).single();
ok(r.data.status === 'received', 'donor sees offer as received');
r = await anon.storage.from('photos').createSignedUrl(path, 60);
ok(!r.error, 'visitors can see photos of available items');

console.log('Donors without an account');
{
  const guest = createClient(BASE);
  let g = await guest.auth.signInAnonymously();
  ok(!g.error, 'guest donor gets a temporary sign-in');
  const guestId = g.data.user.id;
  const gpath = `${guestId}/kettle.png`;
  g = await guest.storage.from('photos').upload(gpath, png, { contentType: 'image/png' });
  ok(!g.error, 'guest uploads a photo to own folder');
  g = await guest.from('offers').insert({ category: 'Kitchenware', title: 'Kettle', condition: 'Good', method: 'drop_off', photos: [gpath], contact_phone: '0700 1' });
  ok(!!g.error && /name/.test(g.error.message), 'guest offer without a name rejected: ' + g.error?.message);
  g = await guest.from('offers').insert({ category: 'Kitchenware', title: 'Kettle', condition: 'Good', method: 'drop_off', photos: [gpath], donor_name: 'Gus Guest' });
  ok(!!g.error && /phone/.test(g.error.message), 'guest offer without a phone rejected: ' + g.error?.message);
  g = await guest.from('offers').insert({ category: 'Kitchenware', title: 'Kettle', condition: 'Good', method: 'drop_off', photos: [path], donor_name: 'Gus Guest', contact_phone: '0700 1' });
  ok(!!g.error, "guest cannot attach someone else's photo");
  g = await guest.from('offers').insert({ category: 'Kitchenware', title: 'Kettle', condition: 'Good', method: 'drop_off', photos: [gpath], donor_name: 'Gus Guest', donor_email: 'gus@example.com', contact_phone: '0700 1', status: 'received' });
  ok(!g.error, 'guest offer saved with name and phone');
  g = await staff.from('offers').select('status,donor_name,donor_email,contact_phone').eq('title', 'Kettle').single();
  ok(g.data?.status === 'submitted' && g.data.donor_name === 'Gus Guest' && g.data.donor_email === 'gus@example.com', 'staff see the guest offer and contact details');
  g = await guest.from('profiles').update({ client_status: 'pending' }).eq('id', guestId);
  ok(!!g.error, 'guest sign-in cannot ask to receive items');
  g = await staff.from('profiles').select('id').not('email', 'is', null);
  ok(!g.data.some((p) => p.id === guestId), 'guest sign-in is left out of the staff people list');
  g = await donor.from('offers').select('donor_name,contact_phone').eq('title', 'Grey sofa').single();
  ok(g.data?.donor_name === 'Dana Donor' && g.data.contact_phone === '0700', 'member offer takes name and phone from the account');
}

console.log('Catalogue and requests');
r = await anon.from('items').select('ref,title,status');
ok(r.data.some((i) => i.id === itemId || i.title === 'Grey sofa'), 'visitors can browse available items');
r = await anon.from('items').insert({ category: 'Other', title: 'x', condition: 'Good' });
ok(!!r.error, 'visitors cannot add items');
r = await donor.from('items').update({ status: 'given' }).eq('id', itemId).select();
ok(!!r.error || r.data.length === 0, 'members cannot change items');
r = await donor.from('requests').insert({ item_id: itemId, method: 'pickup' }).select();
ok(!!r.error && /approved/.test(r.error.message), 'unapproved member cannot request: ' + r.error?.message);
r = await client.from('requests').insert({ item_id: itemId, method: 'delivery' }).select();
ok(!!r.error && /address/.test(r.error.message), 'delivery without address rejected');
r = await client.from('requests').insert({ item_id: itemId, method: 'delivery', delivery_address: '2 Client Rd', preferred_date: '2026-12-20', preferred_time: 'Morning', status: 'completed' }).select().single();
ok(!r.error && r.data.status === 'requested', 'approved client requests item, status forced to requested');
const reqId = r.data.id;
r = await client.from('requests').insert({ item_id: itemId, method: 'pickup' }).select();
ok(!!r.error, 'same client cannot request the same item twice');
r = await client2.from('requests').insert({ item_id: itemId, method: 'pickup' }).select().single();
ok(!r.error, 'second household can also request it');
const req2Id = r.data.id;
r = await client2.from('requests').select('*');
ok(r.data.length === 1, 'clients only see their own requests');
r = await client.from('requests').update({ status: 'approved' }).eq('id', reqId).select();
ok(!!r.error, 'client cannot approve own request');

r = await staff.from('requests').update({ status: 'scheduled', scheduled_at: '2026-12-20T10:00:00Z' }).eq('id', reqId).select().single();
ok(r.data?.status === 'scheduled', 'staff schedule delivery');
r = await staff.from('items').select('status').eq('id', itemId).single();
ok(r.data.status === 'reserved', 'item becomes reserved');
r = await client2.from('requests').select('status,staff_note').eq('id', req2Id).single();
ok(r.data.status === 'declined', 'other household request auto-declined: ' + r.data.staff_note);
r = await anon.from('items').select('id').eq('id', itemId);
ok(r.data.length === 0, 'reserved item leaves the public catalogue');
r = await client.from('items').select('title,status').eq('id', itemId).single();
ok(r.data?.status === 'reserved', 'requesting client can still see the reserved item');

r = await client.from('requests').update({ status: 'cancelled' }).eq('id', reqId).select().single();
ok(r.data?.status === 'cancelled', 'client can cancel own request');
r = await staff.from('items').select('status').eq('id', itemId).single();
ok(r.data.status === 'available', 'cancelling puts the item back in the catalogue');

r = await client2.from('requests').insert({ item_id: itemId, method: 'pickup', preferred_date: '2026-12-21' }).select().single();
const req3 = r.data.id;
await staff.from('requests').update({ status: 'approved' }).eq('id', req3);
r = await staff.from('requests').update({ status: 'completed' }).eq('id', req3).select().single();
r = await staff.from('items').select('status,given_at').eq('id', itemId).single();
ok(r.data.status === 'given' && r.data.given_at, 'completed request marks item given (stock out)');

console.log('Limits');
for (let n = 0; n < 4; n++) {
  const it = await staff.from('items').insert({ category: 'Clothing', title: 'Coat ' + n, condition: 'Good' }).select().single();
  r = await client.from('requests').insert({ item_id: it.data.id, method: 'pickup' }).select();
  if (n < 3) ok(!r.error, `open request ${n + 1} allowed`);
  else ok(!!r.error && /open requests/.test(r.error.message), 'fourth open request blocked: ' + r.error?.message);
}

console.log('Home page top photo');
const jpgBytes = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');
const jpg = new Blob([jpgBytes], { type: 'image/jpeg' });
const heroPath = `hero/test-${run}.jpg`;
r = await donor.storage.from('site').upload(heroPath, jpg, { contentType: 'image/jpeg' });
ok(!!r.error, 'members cannot upload website photos');
r = await staff.storage.from('site').upload(heroPath, jpg, { contentType: 'image/jpeg' });
ok(!r.error, 'staff upload a website photo');
r = await donor.from('app_settings').update({ value: heroPath }).eq('key', 'hero_photo').select();
ok(!!r.error || r.data.length === 0, 'members cannot change the home page photo');
r = await staff.from('app_settings').update({ value: 'https://evil.example/x.jpg' }).eq('key', 'hero_photo').select();
ok(!!r.error, 'home page photo must be a site photo path: ' + r.error?.message);
r = await staff.from('app_settings').update({ value: heroPath }).eq('key', 'hero_photo').select().single();
ok(r.data?.value === heroPath, 'staff choose the home page photo');
r = await anon.from('app_settings').select('value').eq('key', 'hero_photo').single();
ok(r.data?.value === heroPath, 'visitors read the chosen photo');
const pub = anon.storage.from('site').getPublicUrl(heroPath).data.publicUrl;
const res = await fetch(pub);
ok(res.ok && (await res.arrayBuffer()).byteLength === jpgBytes.length, 'visitors can load the photo');
r = await donor.storage.from('site').remove([heroPath]);
ok((await fetch(pub)).ok, 'members cannot delete website photos');
await staff.from('app_settings').update({ value: '' }).eq('key', 'hero_photo');
r = await staff.storage.from('site').remove([heroPath]);
ok(!r.error && !(await fetch(pub)).ok, 'staff remove an old website photo');


console.log('Server');
{
  r = await staff.storage.from('photos').createSignedUrl(path, 60);
  const link = new URL(r.data.signedUrl, BASE);
  let res2 = await fetch(link);
  ok(res2.ok && res2.headers.get('content-type') === 'image/png', 'a photo link opens the photo');
  link.searchParams.set('expires', String(Number(link.searchParams.get('expires')) + 999));
  ok((await fetch(link)).status === 403, 'a changed photo link is refused');
  ok((await fetch(new URL('/files/photos/' + path, BASE))).status === 403, 'a photo without a link is refused');
  r = await donor.storage.from('photos').upload(`${donorId}/../../x.png`, png);
  ok(!!r.error, 'file names cannot leave the folder');
  r = await anon.from('profiles').update({ full_name: 'x' }).eq('id', donorId);
  ok(!!r.error, 'visitors cannot change records');
  r = await anon.from('users').select('*');
  ok(!!r.error, 'sign-in accounts cannot be read');
  r = await donor.from('profiles').select('*, offers(*)');
  ok(!!r.error, 'only the listed links can be read');
  await donor.from('offers').delete().eq('id', offerId);
  r = await staff.from('offers').select('id').eq('id', offerId);
  ok(r.data.length === 1, 'members cannot delete offers');
  const other = createClient(BASE);
  r = await other.auth.signInWithPassword({ email: `donor${run}@example.com`, password: 'wrong password' });
  ok(r.error?.message === 'Invalid login credentials', 'wrong password refused');
  r = await other.auth.signInWithPassword({ email: `DONOR${run}@example.com`, password: 'Passw0rd!long' });
  ok(!r.error && r.data.session.user.id === donorId, 'sign in (email in any case)');
  r = await other.auth.signUp({ email: `donor${run}@example.com`, password: 'Passw0rd!long' });
  ok(/already registered/.test(r.error?.message), 'one account per email');
  await other.auth.signOut();
  r = await other.from('offers').select('id');
  ok(r.data.length === 0 && (await other.auth.getSession()).data.session === null, 'signed out');
  r = await other.auth.resetPasswordForEmail(`donor${run}@example.com`);
  ok(!r.error, 'reset link requested');
  const token = sql(`select token from public.password_reset_tokens where email='donor${run}@example.com'`);
  ok(token.length > 20, 'reset link stored (hashed)');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
