# All Nations Ministries Belfast website

The website for All Nations Ministries, a Christian charity in North Belfast (registered charity NI 604800) that welcomes migrants, refugees and asylum seekers.

It is a plain static site: HTML, CSS and a little JavaScript. There is no build step and nothing to install.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | The homepage |
| `css/styles.css` | All styling, colours and the phone layout |
| `js/main.js` | Phone menu and the contact form |
| `images/hero.svg` | Placeholder for the main photo |
| `images/favicon.svg` | Browser tab icon |

## Preview it

Open `index.html` in a browser, or run a small local server:

```bash
python3 -m http.server 8000
```

Then visit http://localhost:8000.

## Common changes

- **Main photo:** add a photo as `images/hero.jpg` (about 1600 × 1280 pixels, landscape), then change `src="images/hero.svg"` to `src="images/hero.jpg"` in `index.html`.
- **Colours:** edit the values at the top of `css/styles.css` (`--teal`, `--gold`, `--terracotta` and so on).
- **Contact email:** it appears in `index.html` in the Contact section and in the form's `data-to` attribute.

## Contact form

The site has no server, so the form opens the visitor's own email app with their message addressed to anm.belfast@gmail.com. To receive messages directly instead, connect the form to a form service such as Formspree or Netlify Forms.

## Publishing

Any static host works. With GitHub Pages: repository Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`.
