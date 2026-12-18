// Client application: creates the account (if needed) and asks ANM to approve the household.
(async function () {
  "use strict";
  var A = window.ANM;
  var form = document.getElementById("apply-form");
  var stateBox = document.getElementById("apply-state");
  if (!A.ready) { A.notConfigured(stateBox); return; }

  var HOUSING = { hotel: 1, temporary: 1, new_home: 1, settled: 1, other: 1 };
  var profile = await A.getProfile(true);

  function notice(html) { stateBox.innerHTML = '<div class="panel">' + html + "</div>"; form.hidden = true; }

  function nextSteps() {
    return '<ol class="steps">' +
      "<li><strong>We contact you</strong>, usually within a few working days, by phone or text.</li>" +
      "<li><strong>We confirm your household</strong> and give you a household number.</li>" +
      '<li><strong>You choose items</strong> on the <a href="items.html">Available items</a> page, and collect them or we deliver.</li>' +
      "</ol>";
  }

  if (profile && profile.role === "staff") {
    notice('<h2>You are signed in as ANM staff</h2><p>Applications appear on the <a href="staff.html">Staff page</a> under People. ' +
      "To fill in this form for a family, sign out first.</p>");
    return;
  }
  if (profile && profile.client_status === "approved") {
    notice('<h2>Your household is approved</h2><p>Your household number is <strong>' + A.esc(profile.household_ref) +
      '</strong>. You can request items now.</p><div class="form-actions"><a class="btn btn-gold" href="items.html">See available items</a></div>');
    return;
  }
  if (profile && profile.client_status === "pending") {
    notice('<h2>We have your application</h2><p>Sent on ' + A.esc(A.fmtDate(profile.applied_at || profile.updated_at)) +
      ". Thank you. Here is what happens next:</p>" + nextSteps() +
      '<p class="meta">Need to change something? Update your phone or postcode in <a href="account.html">My account</a>, or email <a href="mailto:anm.belfast@gmail.com">anm.belfast@gmail.com</a>.</p>');
    return;
  }

  // Show the form. When signed in, the account already exists, so hide email and password.
  form.hidden = false;
  var f = form.elements;
  if (profile) {
    form.querySelectorAll("[data-account-fields]").forEach(function (el) { el.hidden = true; });
    f.email.required = false; f.password.required = false;
    f.full_name.value = profile.full_name || "";
    f.phone.value = profile.phone || "";
    f.postcode.value = profile.postcode || "";
    ["address", "children_ages", "language", "referral_org", "referral_contact", "needs_note"].forEach(function (k) {
      if (profile[k]) f[k].value = profile[k];
    });
    if (profile.adults) f.adults.value = profile.adults;
    if (profile.children != null) f.children.value = profile.children;
    if (profile.interpreter) f.interpreter.checked = true;
    if (profile.arrived_on) f.arrived_on.value = String(profile.arrived_on).slice(0, 7);
    if (profile.moving_on) f.moving_on.value = profile.moving_on;
    if (profile.housing) form.querySelectorAll('input[name="housing"]').forEach(function (r) { r.checked = r.value === profile.housing; });
    (profile.needs || []).forEach(function (n) {
      var box = form.querySelector('input[name="needs"][value="' + n + '"]'); if (box) box.checked = true;
    });
    if (profile.client_status === "declined") {
      stateBox.innerHTML = '<div class="notice is-warn" style="margin-bottom:20px">Your earlier application was not approved. ' +
        "If your situation has changed, check your answers below and send it again.</div>";
    }
  }

  var summary = document.getElementById("error-summary");
  var status = form.querySelector(".status-line");

  function clearErrors() {
    summary.hidden = true;
    form.querySelectorAll("[aria-invalid]").forEach(function (el) { el.removeAttribute("aria-invalid"); });
    form.querySelectorAll(".field-error").forEach(function (el) { el.remove(); });
  }

  function showErrors(errors) {
    summary.querySelector("ul").innerHTML = errors.map(function (e, i) {
      return '<li><a href="#" data-i="' + i + '">' + A.esc(e.msg) + "</a></li>";
    }).join("");
    errors.forEach(function (e) {
      var target = e.el;
      target.setAttribute("aria-invalid", "true");
      var p = document.createElement("span");
      p.className = "field-error"; p.textContent = e.msg;
      var host = target.closest("fieldset.choice, fieldset.check-grid, .check-line, .field") || target.parentNode;
      if (host.classList.contains("check-line")) host.insertAdjacentElement("afterend", p); else host.appendChild(p);
    });
    summary.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", function (ev) {
        ev.preventDefault();
        var el = errors[Number(a.dataset.i)].el;
        el.scrollIntoView({ block: "center" }); el.focus();
      });
    });
    summary.hidden = false;
    summary.focus();
    summary.scrollIntoView({ block: "start" });
  }

  function intOrNull(v) { var n = parseInt(v, 10); return isNaN(n) ? null : n; }

  form.addEventListener("submit", async function (ev) {
    ev.preventDefault();
    clearErrors();
    A.setStatus(status, "");
    var housingEl = form.querySelector('input[name="housing"]:checked');
    var needs = Array.prototype.map.call(form.querySelectorAll('input[name="needs"]:checked'), function (c) { return c.value; });
    var d = {
      full_name: f.full_name.value.trim(),
      phone: f.phone.value.trim(),
      postcode: f.postcode.value.trim().toUpperCase(),
      address: f.address.value.trim() || null,
      adults: intOrNull(f.adults.value),
      children: intOrNull(f.children.value) || 0,
      children_ages: f.children_ages.value.trim() || null,
      language: f.language.value.trim() || null,
      interpreter: f.interpreter.checked,
      arrived_on: f.arrived_on.value ? f.arrived_on.value + "-01" : null,
      housing: housingEl ? housingEl.value : null,
      moving_on: f.moving_on.value || null,
      referral_org: f.referral_org.value.trim() || null,
      referral_contact: f.referral_contact.value.trim() || null,
      needs: needs,
      needs_note: f.needs_note.value.trim() || null
    };

    var errors = [];
    function err(el, msg) { errors.push({ el: el, msg: msg }); }
    if (!d.full_name) err(f.full_name, "Enter your full name");
    if (!/^[+0-9 ()-]{7,20}$/.test(d.phone)) err(f.phone, "Enter a phone number we can call or text");
    if (!profile) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.value.trim())) err(f.email, "Enter your email address");
      if (f.password.value.length < 8) err(f.password, "Choose a password of at least 8 characters");
    }
    if (!(d.adults >= 1 && d.adults <= 15)) err(f.adults, "Enter how many adults are in your household (1 to 15)");
    if (!(d.children >= 0 && d.children <= 15)) err(f.children, "Enter how many children are in your household (0 to 15)");
    if (!HOUSING[d.housing]) err(form.querySelector('input[name="housing"]'), "Choose where you are living now");
    if (!/^[A-Za-z]{1,2}[0-9][A-Za-z0-9]? ?[0-9][A-Za-z]{2}$/.test(d.postcode)) err(f.postcode, "Enter a full UK postcode, for example BT15 1GY");
    if (!needs.length) err(form.querySelector('input[name="needs"]'), "Tick at least one thing you need");
    if (!f.privacy_consent.checked) err(f.privacy_consent, "Tick the box to agree to how we use your details");
    if (errors.length) { showErrors(errors); return; }

    var button = form.querySelector("button[type=submit]");
    button.disabled = true;
    A.setStatus(status, "Sending your application…");
    var res, emailToConfirm = null;
    if (profile) {
      d.client_status = "pending";
      d.privacy_consent_at = new Date().toISOString();
      res = await A.sb.from("profiles").update(d).eq("id", profile.id);
    } else {
      var email = f.email.value.trim();
      var meta = Object.assign({}, d, { apply: true, privacy_consent: true });
      res = await A.sb.auth.signUp({
        email: email, password: f.password.value,
        options: { emailRedirectTo: location.origin + location.pathname.replace(/[^/]*$/, "account.html"), data: meta }
      });
      if (!res.error && !res.data.session) emailToConfirm = email;
    }
    button.disabled = false;
    if (res.error) { A.setStatus(status, A.friendlyError(res.error), true); return; }

    form.hidden = true;
    stateBox.innerHTML = '<div class="panel apply-done" tabindex="-1">' +
      '<p class="done-mark" aria-hidden="true">✓</p><h2>Application sent</h2>' +
      "<p>Thank you, " + A.esc(d.full_name.split(" ")[0]) + ". We have your application.</p>" +
      (emailToConfirm
        ? '<div class="notice" style="margin:16px 0"><strong>One more step:</strong> we have sent an email to <strong>' + A.esc(emailToConfirm) +
          "</strong>. Open the link in it to confirm your account. Your application is already saved.</div>"
        : "") +
      "<h3>What happens next</h3>" + nextSteps() +
      '<div class="form-actions" style="margin-top:18px"><a class="btn btn-dark" href="items.html">See available items</a>' +
      (emailToConfirm ? "" : '<a class="btn btn-outline-dark" href="account.html">My account</a>') + "</div></div>";
    var done = stateBox.querySelector(".apply-done");
    done.focus();
    window.scrollTo({ top: 0 });
  });
})();
