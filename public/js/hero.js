// Home page: show the top photo that staff chose on the Staff page (Website tab).
// Without one, or before the site is connected, the standard photo from css/home.css stays.
(function () {
  "use strict";
  var area = document.querySelector(".hero-photo-area");
  if (!area) return;
  var KEY = "anm-hero-photo";

  function show(url) {
    if (url) area.style.setProperty("--hero-photo", 'url("' + String(url).replace(/["\\\n]/g, "") + '")');
    else area.style.removeProperty("--hero-photo");
  }
  function remember(url) {
    try { if (url) localStorage.setItem(KEY, url); else localStorage.removeItem(KEY); } catch (e) { /* private mode */ }
  }

  // Show last visit's photo straight away, then check for a newer choice.
  try { show(localStorage.getItem(KEY)); } catch (e) { /* private mode */ }

  var A = window.ANM;
  if (!A || !A.ready) { show(null); return; }
  A.sb.from("app_settings").select("value").eq("key", "hero_photo").maybeSingle().then(function (res) {
    if (res.error) return;
    var url = A.heroUrl(res.data && res.data.value);
    if (!url) { show(null); remember(null); return; }
    var img = new Image();
    img.onload = function () { show(url); remember(url); };
    img.src = url;
  });
})();
