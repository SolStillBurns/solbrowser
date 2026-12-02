/* Navigation du Centre Sol, ajoutée en haut de chaque page Sol. */
"use strict";
(function () {
  const pages = [
    ["about:sol", "Vie privée"],
    ["about:ilots", "Îlots et protection"],
    ["about:apparence", "Apparence"],
    ["about:tor", "Tor"],
  ];
  const here = document.documentURI.split(/[?#]/)[0];
  const nav = document.createElement("nav");
  nav.className = "sol-nav";
  const brand = document.createElement("a");
  brand.className = "sol-brand";
  brand.href = "about:accueil";
  const img = document.createElement("img");
  img.src = "chrome://branding/content/about-logo.png";
  img.alt = "";
  brand.append(img, "Centre Sol");
  nav.append(brand);
  for (const [url, label] of pages) {
    const a = document.createElement("a");
    a.href = url;
    a.textContent = label;
    if (url == here) {
      a.setAttribute("aria-current", "page");
    }
    nav.append(a);
  }
  document.body.prepend(nav);
})();
