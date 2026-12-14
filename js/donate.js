// Donor offer form.
(async function () {
  "use strict";
  var A = window.ANM;
  var area = document.getElementById("offer-area");
  if (!A.ready) { A.notConfigured(area); return; }

  // No account is needed. Signed-in donors can follow their offer under My account.
  var user = await A.getUser();
  var profile = user ? await A.getProfile() : null;

  area.innerHTML =
    (user ? "" : '<p class="notice" style="margin-bottom:20px">No account needed. Already have one? ' +
      '<a href="account.html?next=donate.html">Sign in</a> to follow your offer online.</p>') +
    '<form class="form" id="offer-form" novalidate>' +
      '<div class="row">' +
        '<label class="field">What is it?<input name="title" required maxlength="120" placeholder="e.g. Double wardrobe, white"></label>' +
        '<label class="field">Category<select name="category" required><option value="">Choose…</option>' + A.options(A.CATEGORIES) + '</select></label>' +
      '</div>' +
      '<div class="row">' +
        '<label class="field">Condition<select name="condition" required><option value="">Choose…</option>' + A.options(A.CONDITIONS) + '</select></label>' +
        '<label class="field">Photos <span class="hint">1 to 6 photos. Show the whole item and any marks.</span><input name="photos" type="file" accept="image/*" multiple required></label>' +
      '</div>' +
      '<div class="photo-previews" id="previews" aria-live="polite"></div>' +
      '<label class="field">Description <span class="hint">Size, colour, brand, age, anything we should know</span><textarea name="description" rows="3" maxlength="2000"></textarea></label>' +
      '<fieldset class="choice"><legend>How will it reach us?</legend>' +
        '<label><input type="radio" name="method" value="collection" checked> Please collect it from me</label>' +
        '<label><input type="radio" name="method" value="drop_off"> I will drop it off at NCM House, 218 York Street</label>' +
      '</fieldset>' +
      '<div id="collection-fields" class="form">' +
        '<label class="field">Collection address<textarea name="address" rows="2" autocomplete="street-address"></textarea></label>' +
      '</div>' +
      '<div class="row">' +
        '<label class="field">Your name<input name="donor_name" autocomplete="name" maxlength="120" value="' + A.esc(profile && profile.full_name) + '"></label>' +
        '<label class="field">Email <span class="hint">optional</span><input name="donor_email" type="email" autocomplete="email" maxlength="200" value="' + A.esc(profile && profile.email) + '"></label>' +
      '</div>' +
      '<div class="row">' +
        '<label class="field">Postcode<input name="postcode" autocomplete="postal-code" value="' + A.esc(profile && profile.postcode) + '"></label>' +
        '<label class="field">Phone<input name="contact_phone" type="tel" autocomplete="tel" value="' + A.esc(profile && profile.phone) + '"></label>' +
      '</div>' +
      '<label class="field">When suits you? <span class="hint">Days and times you are usually available</span><input name="preferred_dates" maxlength="200" placeholder="e.g. Weekday evenings, or Saturday morning"></label>' +
      '<div class="form-actions"><button class="btn btn-dark" type="submit">Send offer</button><p class="status-line" role="status" aria-live="polite"></p></div>' +
    '</form>';

  var form = document.getElementById("offer-form");
  var status = form.querySelector(".status-line");
  var collectionFields = document.getElementById("collection-fields");
  var previews = document.getElementById("previews");

  form.addEventListener("change", function (e) {
    if (e.target.name === "method") collectionFields.hidden = e.target.value !== "collection";
    if (e.target.name === "photos") {
      previews.innerHTML = "";
      Array.prototype.slice.call(e.target.files, 0, 6).forEach(function (file) {
        var img = document.createElement("img");
        img.alt = "";
        img.src = URL.createObjectURL(file);
        previews.appendChild(img);
      });
    }
  });

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    var f = form.elements;
    var method = form.querySelector('input[name="method"]:checked').value;
    var files = Array.prototype.slice.call(f.photos.files);
    var problem =
      !f.title.value.trim() ? "Please say what the item is." :
      !f.category.value ? "Please choose a category." :
      !f.condition.value ? "Please choose the condition." :
      files.length === 0 ? "Please add at least one photo." :
      files.length > 6 ? "Please choose no more than 6 photos." :
      method === "collection" && !f.address.value.trim() ? "Please give the collection address." :
      !f.donor_name.value.trim() ? "Please give your name." :
      !f.contact_phone.value.trim() ? "Please give a phone number so we can arrange a time." : "";
    if (problem) { A.setStatus(status, problem, true); return; }

    var button = form.querySelector("button[type=submit]");
    button.disabled = true;
    A.setStatus(status, "Uploading photos…");
    var paths = [];
    var guest = !user;
    try {
      if (guest) {
        // A temporary sign-in, ended as soon as the offer is sent.
        var session = (await A.sb.auth.getSession()).data.session;
        if (!session) {
          var signIn = await A.sb.auth.signInAnonymously();
          if (signIn.error) throw new Error("We could not send your offer just now. Please try again in a few minutes, or email anm.belfast@gmail.com.");
        }
      }
      paths = await A.uploadPhotos(files);
      A.setStatus(status, "Sending your offer…");
      var res = await A.sb.from("offers").insert({
        title: f.title.value.trim(),
        category: f.category.value,
        condition: f.condition.value,
        description: f.description.value.trim() || null,
        photos: paths,
        method: method,
        address: method === "collection" ? f.address.value.trim() : null,
        postcode: f.postcode.value.trim() || null,
        donor_name: f.donor_name.value.trim(),
        donor_email: f.donor_email.value.trim() || null,
        contact_phone: f.contact_phone.value.trim(),
        preferred_dates: f.preferred_dates.value.trim() || null
      });
      if (res.error) throw res.error;
      if (guest) await A.sb.auth.signOut();
      area.innerHTML =
        '<div class="notice"><strong>Thank you!</strong> We have your offer and will be in touch to arrange ' +
        (method === "collection" ? "a collection time" : "a drop-off time") + '. ' +
        (guest ? "We will contact you by phone" + (f.donor_email.value.trim() ? " or email" : "") + "."
               : 'You can follow it under <a href="account.html">My account</a>.') + '</div>' +
        '<div class="form-actions" style="margin-top:16px"><a class="btn btn-outline-dark" href="donate.html">Offer another item</a></div>';
    } catch (err) {
      if (paths.length) await A.sb.storage.from("photos").remove(paths);
      if (guest) await A.sb.auth.signOut();
      A.setStatus(status, A.friendlyError(err), true);
      button.disabled = false;
    }
  });
})();
