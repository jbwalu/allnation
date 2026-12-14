# All Nations Ministries Belfast website

The website for All Nations Ministries, a Christian charity in North Belfast (registered charity NI 604800) that welcomes migrants, refugees and asylum seekers.

It is a plain static site: HTML, CSS and a little JavaScript. There is no build step and nothing to install.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | The homepage |
| `css/styles.css` | Shared styling, colours and the phone menu |
| `css/home.css` | Homepage layout |
| `js/main.js` | Phone menu and the contact form |
| `images/photo-*.jpg` | Homepage photos (stock, see `images/PHOTO-CREDITS.md`) |
| `images/favicon.svg` | Browser tab icon |
| `donate.html` | Donors offer items with photos |
| `items.html` | Catalogue of available items; approved clients request them |
| `account.html` | Sign in, register, follow offers and requests |
| `staff.html` | Staff: offers, requests, schedule, inventory, people, reports |
| `js/config.js` | Connection to the Supabase project |
| `supabase/migrations/` | Database tables and security rules |
| `docs/SETUP.md` | How to switch on donations, inventory and requests |

## Donations and inventory

Donors offer household items such as furniture, appliances and clothes, with photos. Staff accept them, book collection and record them in stock. Approved clients browse what is available and request items for pickup or delivery.

It runs on Supabase, a free hosted database with sign-in and photo storage. Follow [docs/SETUP.md](docs/SETUP.md) to switch it on. Until then the donation pages show a "not switched on yet" message.

## Preview it

Open `index.html` in a browser, or run a small local server:

```bash
python3 -m http.server 8000
```

Then visit http://localhost:8000.

## Common changes

- **Photos:** the homepage uses stock photos from Pexels. To swap in ANM's own photos (with permission from the people shown), add a large and a small copy to `images/` (about 1600 and 900 pixels wide, landscape) and change `src` and `srcset` on the matching `<img>` in `index.html`.
- **Colours:** edit the values at the top of `css/styles.css` (`--teal`, `--gold`, `--terracotta` and so on).
- **Contact email:** it appears in `index.html` in the Contact section and in the form's `data-to` attribute.

## Contact form

The site has no server, so the form opens the visitor's own email app with their message addressed to anm.belfast@gmail.com. To receive messages directly instead, connect the form to a form service such as Formspree or Netlify Forms.

## Publishing

Any static host works. With GitHub Pages: repository Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`.
