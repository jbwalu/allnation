# All Nations Ministries Belfast website

The website for All Nations Ministries, a Christian charity in North Belfast (registered charity NI 604800) that welcomes migrants, refugees and asylum seekers.

The pages are plain HTML, CSS and a little JavaScript in `public/`. Accounts, donations, stock, requests and photos run on a small Laravel (PHP) program with a PostgreSQL database on ANM's server. See [docs/SETUP.md](docs/SETUP.md).

## Files

| Path | What it is |
| --- | --- |
| `public/index.html` | The homepage |
| `public/css/styles.css` | Shared styling, colours and the phone menu |
| `public/css/home.css` | Homepage layout |
| `public/js/main.js` | Phone menu and the contact form |
| `public/images/photo-*.jpg` | Homepage photos (stock, see `public/images/PHOTO-CREDITS.md`) |
| `public/images/favicon.svg` | Browser tab icon |
| `public/donate.html` | Donors offer items with photos |
| `public/apply.html` | Families apply for household items |
| `public/items.html` | Catalogue of available items; approved clients request them |
| `public/account.html` | Sign in, register, follow offers and requests |
| `public/staff.html` | Staff: offers, requests, schedule, inventory, people, reports, website photo |
| `public/js/anm-client.js` | The pages' connection to the server |
| `app/`, `routes/`, `database/` | The server program, its rules and the database tables |
| `docs/SETUP.md` | Running it on the server, deploys, staff accounts, testing |

## Donations and inventory

Donors offer household items such as furniture, appliances and clothes, with photos. Staff accept them, book collection and record them in stock. Approved clients browse what is available and request items for pickup or delivery.

It runs on ANM's server with a PostgreSQL database. Each change to the main branch is tested and put live automatically; see [docs/SETUP.md](docs/SETUP.md).

## Preview it

Follow "Running it on your own computer" in [docs/SETUP.md](docs/SETUP.md), then visit http://localhost:8000.

## Common changes

- **Photos:** the homepage uses stock photos from Pexels. To swap in ANM's own photos (with permission from the people shown), add a large and a small copy to `public/images/` (about 1600 and 900 pixels wide, landscape) and change `src` and `srcset` on the matching `<img>` in `public/index.html`.
- **Colours:** edit the values at the top of `public/css/styles.css` (`--teal`, `--gold`, `--terracotta` and so on).
- **Contact email:** it appears in `public/index.html` in the Contact section and in the form's `data-to` attribute.

## Contact form

The form opens the visitor's own email app with their message addressed to anm.belfast@gmail.com. To receive messages directly instead, connect the form to a form service such as Formspree or Netlify Forms.

## Publishing

Every change to the main branch on GitHub is tested and then put live on the server at `/var/www/anministries`. See [docs/SETUP.md](docs/SETUP.md).
