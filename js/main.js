// All Nations Ministries Belfast: small enhancements for the static site.
(function () {
  "use strict";

  // Mobile menu
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    nav.addEventListener("click", function (event) {
      if (event.target.tagName === "A") {
        nav.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  // Contact form: the site has no server, so the form opens the visitor's
  // email app with the message filled in, addressed to the ministry.
  var form = document.getElementById("contact-form");
  if (!form) return;
  var status = form.querySelector(".form-status");

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var fields = ["name", "email", "message"].map(function (key) { return form.elements[key]; });
    var firstInvalid = null;
    fields.forEach(function (field) {
      var valid = field.checkValidity() && field.value.trim() !== "";
      field.setAttribute("aria-invalid", String(!valid));
      if (!valid && !firstInvalid) firstInvalid = field;
    });
    if (firstInvalid) {
      status.textContent = "Please fill in your name, a valid email and a message.";
      status.classList.add("is-error");
      firstInvalid.focus();
      return;
    }
    status.classList.remove("is-error");

    var name = form.elements.name.value.trim();
    var email = form.elements.email.value.trim();
    var message = form.elements.message.value.trim();
    var subject = "Website enquiry from " + name;
    var body = message + "\n\n" + name + "\n" + email;
    window.location.href = "mailto:" + form.dataset.to +
      "?subject=" + encodeURIComponent(subject) +
      "&body=" + encodeURIComponent(body);
    status.textContent = "Your email app should open with your message. If it does not, email us at " + form.dataset.to + ".";
  });
})();
