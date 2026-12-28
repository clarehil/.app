
const LOCATION_ERROR_MSG = "We couldn't get your location. Please turn on your location or open the web app in a different browser to add a shipping location.";

// Location captured at sign-up (if the sign-up page was able to get it)
function getSignupLocation(){
  try {
    const raw = localStorage.getItem("clarehil_signup_location");
    if(raw){
      const loc = JSON.parse(raw);
      if(loc && loc.address) return String(loc.address);
      if(loc && loc.lat != null && loc.lng != null) return `Lat: ${Number(loc.lat).toFixed(5)}, Lng: ${Number(loc.lng).toFixed(5)}`;
    }
  } catch(e) {}
  return "";
}

let locationBusy = false;

// Asks the device for its REAL current location. Nothing else is ever added:
// success -> the current location is set/replaced (never duplicated);
// failure -> an error is shown and nothing changes.
function requestShippingLocation(cb){
  if(locationBusy) return;

  const fail = () => {
    locationBusy = false;
    state.locationError = LOCATION_ERROR_MSG;
    render();
    toast("Couldn't get your location");
  };

  if(!navigator.geolocation){ fail(); return; }

  locationBusy = true;
  state.locationError = "";
  render();

  navigator.geolocation.getCurrentPosition(pos => {
    locationBusy = false;
    state.shippingAddress = `Lat: ${pos.coords.latitude.toFixed(5)}, Lng: ${pos.coords.longitude.toFixed(5)}`;
    state.locationError = "";
    render();
    if(cb) cb();
  }, fail, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
}
/* ==========================================================================
   LUMĒ — Luxury Commerce (demo front end)
   No backend: "checkout", "payment", etc. mutate local state so every
   control has a real, visible effect instead of doing nothing.

   Structure:
   1. Data
   2. State
   3. Utilities
   4. Icons
   5. Chrome — top bar / tab bar / app shell
   6. Views  — one function per screen, returns HTML for <main>
   7. Bindings — wires up the buttons a view just rendered
   8. Router
   ========================================================================== */

/* ---------------------------------------------------------------------- */
/* 1. Data                                                                 */
/* ---------------------------------------------------------------------- */
const image = id => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=88`;

let products = [];

const categories = [
  ["Furniture", image("photo-1618221195710-dd6b41faaea6")],
  ["Lighting", image("photo-1524484485831-a92ffc0de03f")],
  ["Decor", image("photo-1600210492486-724fe5c67fb0")],
  ["Dining", image("photo-1600566753086-00f18fb6b3ea")]
];

const PROMO_CODE = "LUME10"; // 10% off — the only code the demo recognises

/* ---------------------------------------------------------------------- */
/* 2. State                                                                */
/* ---------------------------------------------------------------------- */
const state = {
  user: { id: '', name: 'Customer', email: '', phone: '', avatar: '' },
  wishlist: new Set(),
  cart: [],
  orders: [],
  query: "",
  shippingAddress: "",
  locationError: "",
  categoryMenuOpen: false,
  detailImage: 0,
  color: 0,
  size: 0,
  quantity: 1,
  tab: "Overview",
  promoInput: "",
  promoApplied: false,
  addresses: [],
  payments: [
    { id: 1, brand: "Mastercard", last4: "4587", exp: "08/28", isDefault: true }
  ],
  settings: { orderUpdates: true, newArrivals: true, promoEmails: false },
  faqOpen: null,
  lastOrder: null,
  nextAddressId: 1,
  nextPaymentId: 2
};

/* ---------------------------------------------------------------------- */
/* 3. Utilities                                                            */
/* ---------------------------------------------------------------------- */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const money = n => `₦${Math.round(n).toLocaleString("en-NG")}`;
const product = id => products.find(p => String(p.id) === String(id));

// Makes sure every list a view relies on is really an array, so one badly
// filled product can never break a page.
function normalizeProduct(p) {
  const arr = v => Array.isArray(v) ? v : [];
  p.id = String(p.id);
  p.images = arr(p.images);
  p.colors = arr(p.colors);
  p.colorNames = arr(p.colorNames);
  p.sizes = arr(p.sizes);
  p.features = arr(p.features);
  p.specs = arr(p.specs);
  p.variations = arr(p.variations);
  p.tags = arr(p.tags);
  return p;
}

/* Wishlist + bag are saved in localStorage (per signed-in user) so they
   survive refreshes, sign-outs and closing the browser. Ids are always
   stored as strings so numeric and UUID product ids both work. */
const shopKey = kind => `clarehil_${kind}_${state.user.id || "guest"}`;

function saveShopState() {
  try {
    localStorage.setItem(shopKey("wishlist"), JSON.stringify(Array.from(state.wishlist)));
    localStorage.setItem(shopKey("cart"), JSON.stringify(state.cart));
  } catch (e) { console.warn("Could not save wishlist/bag locally", e); }
}

function loadShopState() {
  try {
    const w = JSON.parse(localStorage.getItem(shopKey("wishlist")) || "[]");
    state.wishlist = new Set(Array.isArray(w) ? w.map(String) : []);
  } catch (e) { state.wishlist = new Set(); }
  try {
    const c = JSON.parse(localStorage.getItem(shopKey("cart")) || "[]");
    state.cart = Array.isArray(c)
      ? c.filter(x => x && x.id != null).map(x => ({ id: String(x.id), quantity: Math.max(1, Math.floor(Number(x.quantity)) || 1), color: Number(x.color) || 0, size: Number(x.size) || 0 }))
      : [];
  } catch (e) { state.cart = []; }
}

const wishHas = id => state.wishlist.has(String(id));

async function loadProductsFromSupabase() {
  const { data, error } = await window.sb.from('products').select('*').eq('status','published').order('created_at',{ascending:false});
  if (error) { console.error(error); toast('Could not load products.'); return; }
  products = (data || []).map(window.mapProduct).map(normalizeProduct);
  // Drop saved items whose product was deleted/unpublished by the admin.
  const known = new Set(products.map(p => String(p.id)));
  state.cart = state.cart.filter(l => known.has(String(l.id)));
  state.wishlist = new Set(Array.from(state.wishlist).filter(id => known.has(String(id))));
  saveShopState();
  render();
}

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const cartCount = () => state.cart.reduce((a, x) => a + x.quantity, 0);
const cartLines = () => state.cart.map(line => ({ line, item: product(line.id) })).filter(x => x.item);
const cartSubtotal = () => cartLines().reduce((a, { line, item }) => a + item.price * line.quantity, 0);
const cartDiscount = () => (state.promoApplied ? cartSubtotal() * 0.1 : 0);
const cartTotal = () => cartSubtotal() - cartDiscount();

function on(selector, event, handler) {
  $$(selector).forEach(el => el.addEventListener(event, handler));
}

let toastTimer = null;
let toastMessage = "";
let toastUntil = 0;
function toast(message) {
  toastMessage = message;
  toastUntil = Date.now() + 2200;
  showToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast")?.classList.remove("show"), 2200);
}

// Re-shows the current message after the page has been redrawn.
function showToast() {
  const t = $("#toast");
  if (!t || Date.now() >= toastUntil) return;
  t.textContent = toastMessage;
  t.classList.add("show");
}

function go(hash) {
  const target = hash ? "#" + hash : "";
  if (location.hash === target) render();   // same page: no hashchange fires, so redraw (also closes the menu)
  else location.hash = hash;
}

/* ---------------------------------------------------------------------- */
/* 4. Icons                                                                */
/* ---------------------------------------------------------------------- */
function icon(name) {
  const paths = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    heart: '<path d="M20.8 8.7c0 5.2-8.8 10.3-8.8 10.3S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.1a4.7 4.7 0 0 1 8.8 2.6Z"/>',
    bag: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="currentColor"><path d="M256 144C256 108.7 284.7 80 320 80C355.3 80 384 108.7 384 144L384 192L256 192L256 144zM208 192L144 192C117.5 192 96 213.5 96 240L96 448C96 501 139 544 192 544L448 544C501 544 544 501 544 448L544 240C544 213.5 522.5 192 496 192L432 192L432 144C432 82.1 381.9 32 320 32C258.1 32 208 82.1 208 144L208 192zM232 240C245.3 240 256 250.7 256 264C256 277.3 245.3 288 232 288C218.7 288 208 277.3 208 264C208 250.7 218.7 240 232 240zM384 264C384 250.7 394.7 240 408 240C421.3 240 432 250.7 432 264C432 277.3 421.3 288 408 288C394.7 288 384 277.3 384 264z"/></svg>`,
    arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    chevDown: '<path d="m6 9 6 6 6-6"/>',
    truck: '<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    shield: '<path d="M12 3 20 6v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6l8-3Z"/><path d="m9 12 2 2 4-4"/>',
    returns: '<path d="M4 7v5h5"/><path d="M20 17v-5h-5"/><path d="M6 12a7 7 0 0 1 12-4M18 12a7 7 0 0 1-12 4"/>',
    expand: '<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
    home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6 10v9h12v-9"/>',
    user: '<circle cx="12" cy="8" r="3.4"/><path d="M5 20c1.5-4 4-5.5 7-5.5s5.5 1.5 7 5.5"/>',
    gear: `<svg class="icon-fill" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="currentColor"><path d="M415.9 274.5C428.1 271.2 440.9 277 446.4 288.3L465 325.9C475.3 327.3 485.4 330.1 494.9 334L529.9 310.7C540.4 303.7 554.3 305.1 563.2 314L582.4 333.2C591.3 342.1 592.7 356.1 585.7 366.5L562.4 401.4C564.3 406.1 566 411 567.4 416.1C568.8 421.2 569.7 426.2 570.4 431.3L608.1 449.9C619.4 455.5 625.2 468.3 621.9 480.4L614.9 506.6C611.6 518.7 600.3 526.9 587.7 526.1L545.7 523.4C539.4 531.5 532.1 539 523.8 545.4L526.5 587.3C527.3 599.9 519.1 611.3 507 614.5L480.8 621.5C468.6 624.8 455.9 619 450.3 607.7L431.7 570.1C421.4 568.7 411.3 565.9 401.8 562L366.8 585.3C356.3 592.3 342.4 590.9 333.5 582L314.3 562.8C305.4 553.9 304 540 311 529.5L334.3 494.5C332.4 489.8 330.7 484.9 329.3 479.8C327.9 474.7 327 469.6 326.3 464.6L288.6 446C277.3 440.4 271.6 427.6 274.8 415.5L281.8 389.3C285.1 377.2 296.4 369 309 369.8L350.9 372.5C357.2 364.4 364.5 356.9 372.8 350.5L370.1 308.7C369.3 296.1 377.5 284.7 389.6 281.5L415.8 274.5zM448.4 404C424.1 404 404.4 423.7 404.5 448.1C404.5 472.4 424.2 492 448.5 492C472.8 492 492.5 472.3 492.5 448C492.4 423.6 472.7 404 448.4 404zM224.9 18.5L251.1 25.5C263.2 28.8 271.4 40.2 270.6 52.7L267.9 94.5C276.2 100.9 283.5 108.3 289.8 116.5L331.8 113.8C344.3 113 355.7 121.2 359 133.3L366 159.5C369.2 171.6 363.5 184.4 352.2 190L314.5 208.6C313.8 213.7 312.8 218.8 311.5 223.8C310.2 228.8 308.4 233.8 306.5 238.5L329.8 273.5C336.8 284 335.4 297.9 326.5 306.8L307.3 326C298.4 334.9 284.5 336.3 274 329.3L239 306C229.5 309.9 219.4 312.7 209.1 314.1L190.5 351.7C184.9 363 172.1 368.7 160 365.5L133.8 358.5C121.6 355.2 113.5 343.8 114.3 331.3L117 289.4C108.7 283 101.4 275.6 95.1 267.4L53.1 270.1C40.6 270.9 29.2 262.7 25.9 250.6L18.9 224.4C15.7 212.3 21.4 199.5 32.7 193.9L70.4 175.3C71.1 170.2 72.1 165.2 73.4 160.1C74.8 155 76.4 150.1 78.4 145.4L55.1 110.5C48.1 100 49.5 86.1 58.4 77.2L77.6 58C86.5 49.1 100.4 47.7 110.9 54.7L145.9 78C155.4 74.1 165.5 71.3 175.8 69.9L194.4 32.3C200 21 212.7 15.3 224.9 18.5zM192.4 148C168.1 148 148.4 167.7 148.4 192C148.4 216.3 168.1 236 192.4 236C216.7 236 236.4 216.3 236.4 192C236.4 167.7 216.7 148 192.4 148z"/></svg>`,
    mail: '<path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/>',
    card: '<path d="M3 7h18v10H3z"/><path d="M3 10h18"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.3"/>',
    chat: '<path d="M4 5h16v11H9l-5 4V5Z"/>',
    phone: '<path d="M6.5 3.5 9 7l-2 2.2c.9 2 2.8 3.9 4.8 4.8L14 12l3.5 2.5-.7 3a17 17 0 0 1-13.8-13.8Z"/>',
    shirt: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="currentColor"><path d="M320.2 176C364.4 176 400.2 140.2 400.2 96L453.7 96C470.7 96 487 102.7 499 114.7L617.6 233.4C630.1 245.9 630.1 266.2 617.6 278.7L566.9 329.4C554.4 341.9 534.1 341.9 521.6 329.4L480.2 288L480.2 512C480.2 547.3 451.5 576 416.2 576L224.2 576C188.9 576 160.2 547.3 160.2 512L160.2 288L118.8 329.4C106.3 341.9 86 341.9 73.5 329.4L22.9 278.6C10.4 266.1 10.4 245.8 22.9 233.3L141.5 114.7C153.5 102.7 169.8 96 186.8 96L240.3 96C240.3 140.2 276.1 176 320.3 176z"/></svg>`,
    trouser: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="currentColor"><path d="M224 64H416L448 256L384 576H304L320 352L256 576H192L128 256L160 64H224Z"/></svg>`,
    shoe: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="currentColor"><path d="M328 256C306.9 243.9 285.7 231.8 256 226.7L256 86.4C289.7 77 343.4 64 384 64C480 64 608 112 608 192C608 272 488.4 288 432 288C384 288 356 272 328 256zM160 96L208 96L208 224L160 224C124.7 224 96 195.3 96 160C96 124.7 124.7 96 160 96zM264 384C292 368 320 352 368 352C424.4 352 544 368 544 448C544 528 416 576 320 576C279.5 576 225.7 563 192 553.6L192 413.3C221.7 408.1 242.9 396 264 383.9zM96 544C60.7 544 32 515.3 32 480C32 444.7 60.7 416 96 416L144 416L144 544L96 544z"/></svg>`,
    watch: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="currentColor"><path d="M264.5 64C251.2 64 240.5 74.7 240.5 88C240.5 101.3 251.2 112 264.5 112L296.5 112L296.5 137.3C188.5 149.2 104.5 240.8 104.5 352C104.5 471.3 201.2 568 320.5 568C439.8 568 536.5 471.3 536.5 352C536.5 312.2 525.7 274.9 506.9 242.8L535.1 214.6C547.6 202.1 547.6 181.8 535.1 169.3C522.6 156.8 502.3 156.8 489.8 169.3L466.4 192.7C433.5 162.5 391.2 142.4 344.4 137.2L344.4 111.9L376.4 111.9C389.7 111.9 400.4 101.2 400.4 87.9C400.4 74.6 389.7 63.9 376.4 63.9L264.4 63.9zM344.5 248L344.5 352C344.5 365.3 333.8 376 320.5 376C307.2 376 296.5 365.3 296.5 352L296.5 248C296.5 234.7 307.2 224 320.5 224C333.8 224 344.5 234.7 344.5 248z"/></svg>`,
    hat: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="currentColor"><path d="M405.5 349.6C439.2 349.6 487.8 342.7 487.8 302.6C488 295.9 488.7 300.8 466.9 206.4C462.3 187.3 458.2 178.6 424.6 161.8C398.5 148.5 341.7 126.4 324.9 126.4C309.2 126.4 304.7 146.6 286 146.6C268 146.6 254.7 131.5 237.9 131.5C221.8 131.5 211.2 142.5 203.1 165.1C175.6 242.7 176.8 239.4 177 243.4C177 268.2 274.6 349.5 405.5 349.5zM493 318.8C497.7 340.8 497.7 343.1 497.7 346C497.7 383.7 455.4 404.6 399.7 404.6C274 404.7 163.8 331 163.8 282.3C163.8 275.5 165.2 268.8 167.9 262.6C122.7 264.9 64.1 272.9 64.1 324.6C64.1 409.3 264.7 513.6 423.6 513.6C545.4 513.6 576.1 458.5 576.1 415C576.1 380.8 546.5 342 493.2 318.8z"/></svg>`,
    sparkles: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="currentColor"><path d="M320 64L352 192L480 224L352 256L320 384L288 256L160 224L288 192L320 64ZM480 384L496 448L560 464L496 480L480 544L464 480L400 464L464 448L480 384Z"/></svg>`,

  };
  const iconData = paths[name] || "";
  if (iconData.trim().startsWith("<svg")) return iconData;
  return `<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">${iconData}</svg>`;
}

/* ---------------------------------------------------------------------- */
/* 5. Chrome                                                               */
/* ---------------------------------------------------------------------- */
function topbar({ title = "", back = false } = {}) {
  if (back) {
    return `<header class="topbar sub">
      <button class="icon-circle" data-back aria-label="Go back">${icon("back")}</button>
      <span class="bar-title">${title}</span>
    </header>`;
  }
  return `<header class="topbar">
    <a class="brand-lockup" href="#" data-nav="home" aria-label="Clarehil Styles home">
      <img class="brand-logo" src="assets/clarehil-styles-logo.png" alt="Clarehil Styles" decoding="async">
    </a>
    <button class="icon-circle topbar-account" data-nav="account" aria-label="Account">
      ${state.user.avatar
        ? `<img class="topbar-avatar" src="${escapeHtml(state.user.avatar)}" data-profile-avatar="${escapeHtml(state.user.id || '')}" onerror="window.handleProfileAvatarError && window.handleProfileAvatarError(this)" alt="${escapeHtml(state.user.name || 'Account')}">`
        : `<span class="topbar-initial">${escapeHtml((state.user.name || 'C').trim().charAt(0).toUpperCase())}</span>`}
    </button>
  </header>`;
}

function tabbar(active) {
  const wishCount = state.wishlist.size;
  const bagCount = cartCount();
  const item = (key, label, iconName, badge) => `
    <button class="menu-item ${active === key ? "active" : ""}" data-nav="${key}">
      <span class="menu-item-icon">${icon(iconName)}${badge ? `<b>${badge}</b>` : ""}</span>
      <span>${label}</span>
    </button>`;
  return `
    <button class="menu-fab" id="menuFab" aria-label="Open menu">${icon("menu")}</button>
    <div class="menu-popup-overlay" id="menuOverlay">
      <div class="menu-popup" role="dialog" aria-label="Navigation menu">
        <button class="menu-popup-close" id="menuPopupClose" aria-label="Close menu">${icon("close")}</button>
        <div class="menu-popup-title">Menu</div>
        <div class="menu-popup-rule"></div>
        <div class="menu-popup-grid">
          ${item("home", "Home", "home")}
          ${item("wishlist", "Wishlist", "heart", wishCount || "")}
          ${item("cart", "Bag", "bag", bagCount || "")}
          ${item("account", "Account", "user")}
        </div>
      </div>
    </div>`;
}

function lightbox(src) {
  return `<div class="lightbox" id="lightbox">
    <button id="closeLightbox" aria-label="Close">${icon("close")}</button>
    <img id="lightboxImg" src="${src || ""}" alt="">
  </div>`;
}

/**
 * Renders a full screen: chrome + view content, then rebinds events.
 * @param {string} inner - HTML for <main>
 * @param {object} opts - { title, back, tab } — tab shows the tab bar; back shows a back header
 */
function paint(inner, opts = {}) {
  $("#app").innerHTML = `
    ${topbar(opts)}
    <main class="screen ${opts.tab ? "has-menu-fab" : ""}">${inner}</main>
    ${opts.tab ? tabbar(opts.tab) : ""}
    <div class="toast" id="toast"></div>
    ${lightbox()}
  `;
  try { bindChrome(); } catch (err) { console.error(err); }
  showToast();
}

/* ---------------------------------------------------------------------- */
/* 6. Views                                                                */
/* ---------------------------------------------------------------------- */
function productCard(p) {
  return `<article class="product-card">
    <button class="heart-btn ${wishHas(p.id) ? "active" : ""}" data-wish-id="${p.id}" aria-label="Toggle wishlist">${icon("heart")}</button>
    <button class="product-image" data-open-product="${p.id}"><img src="${p.images[0]}" alt="${p.name}" loading="lazy"></button>
    <div class="product-info">
      <span class="eyebrow">${p.category}</span>
      <h3>${p.name}</h3>
      <div class="product-price-row">
        <strong>${money(p.price)}</strong>
        <button class="add-btn" data-add="${p.id}" aria-label="Add to bag">${icon("bag")}</button>
      </div>
    </div>
  </article>`;
}

/* ---------- order history (saved on this device and in Supabase) ---------- */
function readLocalOrders() {
  try {
    const list = JSON.parse(localStorage.getItem(shopKey("orders")) || "[]");
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

function writeLocalOrders() {
  try { localStorage.setItem(shopKey("orders"), JSON.stringify(state.orders.slice(0, 30))); }
  catch (e) { console.warn("Could not save orders locally", e); }
}

async function uploadOrder(order) {
  const { error } = await window.sb.from('orders').insert({
    user_id: state.user.id, code: order.code, items: order.items, total: order.total
  });
  // 23505 = this order is already saved.
  if (error && error.code !== '23505') console.warn('Order not saved to Supabase yet.', error);
}

async function loadOrders() {
  state.orders = readLocalOrders();
  try {
    const { data, error } = await window.sb.from('orders').select('code,items,total,created_at')
      .eq('user_id', state.user.id).order('created_at', { ascending: false }).limit(30);
    if (error) throw error;
    const saved = new Set(data.map(o => o.code));
    const pending = readLocalOrders().filter(o => !saved.has(o.code));
    for (const order of pending) await uploadOrder(order);
    state.orders = [...pending, ...data];
    writeLocalOrders();
  } catch (e) { console.warn('Could not load orders from Supabase.', e); }
}

function recentOrdersList(limit) {
  const rows = state.orders.flatMap(o => (o.items || []).map(item => ({ o, item }))).slice(0, limit);
  if (!rows.length) return `<p style="font-size:13px;color:var(--ink-soft)">No orders yet.</p>`;
  return rows.map(({ o, item }) => `<button class="order-row" ${product(item.id) ? `data-open-product="${escapeHtml(item.id)}"` : ""}>
    <span class="order-thumb"><img src="${escapeHtml(item.image || "")}" alt=""></span>
    <span class="order-row-mid"><strong>${escapeHtml(item.name)}</strong><span>Order #${escapeHtml(o.code)} · Qty ${Number(item.quantity) || 1} · ${money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</span></span>
    <span class="order-status transit">Sent</span>
  </button>`).join("");
}

function viewHome() {
  const q = state.query.toLowerCase();
  const filtered = products.filter(p => `${p.name} ${p.category}`.toLowerCase().includes(q));
  return `
    <section class="search-row">
      ${icon("search")}
      <input id="search" placeholder="Search the collection" value="${escapeHtml(state.query)}">
    </section>

    <section class="hero">
      <span class="eyebrow">Spring 2026</span>
      <h1>Modern living,<br>elevated.</h1>
      <p>Curated pieces designed to make everyday spaces feel extraordinary.</p>
      <button class="btn-primary" data-scroll-shop>Shop now ${icon("arrow")}</button>
    </section>

    <section class="block">
      <div class="block-head"><h2>Shop by category</h2><button id="categoryToggle" class="icon-circle">${icon("menu")}</button></div>
      <div class="category-popup ${state.categoryMenuOpen ? "open" : ""}" id="categoryPopup"><div class="category-popup-card">
      ${[["Shirts","shirt"],["Shoes","shoe"],["Bags","bag"],["Watches","watch"],["Hats","hat"],["Accessories","sparkles"]].map(([n,i])=>`<button class="category-item" data-cat="${n}"><span class="category-item-icon">${icon(i)}</span><span>${n}</span></button>`).join("")}
      </div></div></section>

    <section class="block" id="shop">
      <div class="block-head"><h2>Featured pieces</h2></div>
      <div class="product-grid">
        ${filtered.length ? filtered.map(productCard).join("") : `<div class="empty-state">${state.query ? `Nothing matches “${escapeHtml(state.query)}” yet.` : `No products have been published yet. Please check back soon.`}</div>`}
      </div>
    </section>

    <section class="block orders-block">
      <div class="block-head"><h2>Recent orders</h2><button class="text-btn" data-nav="account">View all</button></div>
      <div>${recentOrdersList(2)}</div>
    </section>

    <section class="promo-banner">
      <span class="eyebrow">Members only</span>
      <h3>10% off your<br>first order.</h3>
      <p>Use code <strong>${PROMO_CODE}</strong> at checkout to unlock it.</p>
      <button class="btn-secondary" data-copy-promo>Copy code</button>
    </section>

    <section class="cta-banner">
      <div class="cta-glow"></div>
      <span class="eyebrow">Design without compromise</span>
      <h2>Transform your space.</h2>
      <p>Small details, considered design — a home that feels entirely yours.</p>
      <button class="btn-primary" data-scroll-shop>Explore the collection ${icon("arrow")}</button>
    </section>

    <footer class="app-footer">
      <button data-scroll-shop>Shop</button>
      <button data-cat="Furniture">Collections</button>
      <button data-nav="about">About</button>
      <button data-nav="support">Support</button>
      <span class="foot-line">© 2026 Lumē Studio</span>
    </footer>
  `;
}

function galleryDetail(p) {
  const img = p.images[state.detailImage % p.images.length];
  return `
    <div class="crumb">
      <button data-nav="home">Home</button><span>/</span><span>${p.category}</span><span>/</span><strong>${p.name}</strong>
    </div>
    <div class="gallery">
      <div class="gallery-main">
        <img src="${img}" alt="${p.name}">
        <button class="gallery-expand" id="expand">${icon("expand")}</button>
        <div class="gallery-dots">
          ${p.images.map((_, i) => `<button class="gallery-dot ${i === state.detailImage ? "active" : ""}" data-img="${i}"></button>`).join("")}
        </div>
      </div>
      <div class="thumb-row">
        ${p.images.map((img2, i) => `<button class="thumb ${i === state.detailImage ? "active" : ""}" data-img="${i}"><img src="${img2}" alt=""></button>`).join("")}
      </div>
    </div>`;
}

function tabContent(p) {
  if (state.tab === "Specifications") {
    return `<div class="tab-panel">
      <p>Thoughtfully selected materials and dimensions, presented with quiet precision.</p>
      <div class="spec-list">${p.specs.map(([k, v]) => `<div><span>${k}</span><strong>${v}</strong></div>`).join("")}</div>
    </div>`;
  }
  if (state.tab === "What's in the Box") {
    return `<div class="tab-panel">
      <p>Everything you need, nothing you don't. Your ${p.name} arrives carefully prepared.</p>
      <div class="box-list">${p.box.map((x, i) => `<div><span>${String(i + 1).padStart(2, "0")}</span><strong>${x}</strong></div>`).join("")}</div>
    </div>`;
  }
  if (state.tab === "Reviews") {
    return `<div class="tab-panel">
      <p>${p.rating} ★★★★★ based on ${p.reviews.toLocaleString()} verified reviews.</p>
      <div class="review-summary">${[92, 6, 2, 0, 0].map((n, i) => `<div><span>${5 - i}</span><i style="--fill:${n}%"></i></div>`).join("")}</div>
      <div class="review-quote">
        <p>"Beautifully considered from every angle — the materials feel exceptional and the piece has become part of the room."</p>
        <small>Verified customer · 14 days ago</small>
      </div>
    </div>`;
  }
  return `<div class="tab-panel">
    <p>${p.description} Every detail is considered to make the experience feel effortless, elevated and quietly personal.</p>
    <ul class="feature-list">${p.features.map(x => `<li>${icon("check")}<span>${x}</span></li>`).join("")}</ul>
  </div>`;
}

function viewDetail(p) {
  const related = products.filter(x => x.id !== p.id).slice(0, 4);
  return `
    ${galleryDetail(p)}
    <div class="detail-info">
      <span class="eyebrow">${p.brand}</span>
      <h1>${p.name}</h1>
      <p class="detail-sub">${p.category} · Premium Collection</p>
      <div class="detail-rating">
        <span class="stars">★★★★★</span><strong>${p.rating}</strong>
        <button id="reviewsLink">${p.reviews} reviews</button>
      </div>
      <div class="detail-price-row">
        <strong>${money(p.price)}</strong>
        <span class="stock-pill">${p.stock}</span>
      </div>
      <p class="detail-desc">${p.description}</p>

      <div class="option-group">
        <div class="option-label"><strong>Color</strong><span>${p.colorNames[state.color]}</span></div>
        <div class="color-options">
          ${p.colors.map((c, i) => `<button class="color-swatch ${i === state.color ? "selected" : ""}" style="background:${c}" data-color="${i}" aria-label="${p.colorNames[i]}"></button>`).join("")}
        </div>
      </div>
      <div class="option-group">
        <div class="option-label"><strong>Size / Variant</strong><span>${p.sizes[state.size]}</span></div>
        <div class="size-options">
          ${p.sizes.map((s, i) => `<button class="size-option ${i === state.size ? "selected" : ""}" data-size="${i}">${s}</button>`).join("")}
        </div>
      </div>

      <div class="purchase-row">
        <div class="qty-stepper">
          <button data-qty="-1" aria-label="Decrease quantity">−</button>
          <span>${state.quantity}</span>
          <button data-qty="1" aria-label="Increase quantity">+</button>
        </div>
        <button class="btn-dark add-bag-btn" id="addBag">${icon("bag")} Add to bag</button>
        <button class="wish-toggle ${wishHas(p.id) ? "active" : ""}" id="wishToggle" aria-label="Toggle wishlist">${icon("heart")}</button>
      </div>

      <div class="service-grid">
        <div>${icon("truck")}<div><strong>Free delivery</strong><span>2–5 business days</span></div></div>
        <div>${icon("shield")}<div><strong>Secure checkout</strong><span>100% safe & encrypted</span></div></div>
        <div>${icon("returns")}<div><strong>Easy returns</strong><span>14-day return policy</span></div></div>
      </div>
    </div>

    <div class="detail-tabs">
      ${["Overview", "Specifications", "What's in the Box", "Reviews"].map(t => `<button class="detail-tab ${state.tab === t ? "active" : ""}" data-tab="${t}">${t}</button>`).join("")}
    </div>
    ${tabContent(p)}

    <section class="block">
      <div class="block-head"><h2>You may also like</h2></div>
    </section>
    <div class="related-scroller">${related.map(productCard).join("")}</div>
  `;
}

function viewCart() {
  const lines = cartLines();
  const count = cartCount();
  if (!lines.length) {
    return `
      <div class="page-heading"><h1>Your bag</h1></div>
      <div class="cart-empty">
        <h2>Nothing here yet.</h2>
        <p>Explore the collection and add something you love.</p>
        <button class="btn-primary" data-nav="home">Continue shopping</button>
      </div>`;
  }
  return `
    <div class="page-heading">
      <h1>${count} item${count === 1 ? "" : "s"} in your bag</h1>
      <p>Review your items, make any changes, and check out when you're ready.</p>
    </div>
    <div>${lines.map(({ line, item }) => `
      <article class="cart-item">
        <button class="cart-item-image" data-open-product="${item.id}"><img src="${item.images[0]}" alt=""></button>
        <div class="cart-item-info">
          <span class="eyebrow">${item.brand}</span>
          <h3>${item.name}</h3>
          <p>${[item.colorNames[line.color || 0], item.sizes[line.size || 0]].filter(Boolean).join(" · ")}</p>
          <div class="cart-qty">
            <button data-cid="${item.id}" data-cq="-1" aria-label="Decrease quantity">−</button>
            <span>${line.quantity}</span>
            <button data-cid="${item.id}" data-cq="1" aria-label="Increase quantity">+</button>
          </div>
        </div>
        <div class="cart-item-right">
          <strong>${money(item.price * line.quantity)}</strong>
          <button class="cart-remove" data-remove="${item.id}">Remove</button>
        </div>
      </article>`).join("")}
    </div>

    <div class="promo-row">
      <input id="promo" placeholder="Promo code" value="${escapeHtml(state.promoInput)}">
      <button id="promoBtn">Apply</button>
    </div>

    <section class="summary-card">
      <h2 style="font-size:15px;margin-bottom:12px;">Order summary</h2>
      <div class="summary-line"><span>Subtotal (${count} item${count === 1 ? "" : "s"})</span><strong>${money(cartSubtotal())}</strong></div>
      ${state.promoApplied ? `<div class="summary-line discount"><span>Promo (${PROMO_CODE})</span><strong>−${money(cartDiscount())}</strong></div>` : ""}
      <div class="summary-line"><span>Shipping</span><strong>Free</strong></div>
      <div class="summary-total"><span>Total</span><strong>${money(cartTotal())}</strong></div>
      <button class="btn-dark btn-block" id="checkout">Proceed to checkout →</button>
      <div class="secure-note">${icon("shield")} Secure checkout · 100% safe & encrypted</div>
    </section>
  `;
}

/* Orders are sent to the store on WhatsApp. */
const WHATSAPP_NUMBER = "2348033296687";

function buildWhatsAppOrder(code) {
  const items = cartLines().map(({ line, item }, i) => {
    const color = item.colorNames[line.color || 0];
    const size = item.sizes[line.size || 0];
    const image = item.images[0] || "";
    return [
      `${i + 1}. ${item.name}${item.brand ? ` (${item.brand})` : ""}`,
      color ? `Color: ${color}` : "",
      size ? `Size: ${size}` : "",
      `Quantity: ${line.quantity}`,
      `Price: ${money(item.price)} each = ${money(item.price * line.quantity)}`,
      // Only web links can be shared; embedded image data is left out.
      image && !image.startsWith("data:") ? `Image: ${new URL(image, window.location.href).href}` : ""
    ].filter(Boolean).join("\n");
  });
  const text = [
    `Hello Clarehil Styles, I would like to order:`,
    `Order #${code}`,
    items.join("\n\n"),
    [
      `Subtotal: ${money(cartSubtotal())}`,
      state.promoApplied ? `Promo (${PROMO_CODE}): -${money(cartDiscount())}` : "",
      `Shipping: Free`,
      `Total: ${money(cartTotal())}`
    ].filter(Boolean).join("\n"),
    [
      `Name: ${state.user.name || "Customer"}`,
      state.user.email ? `Email: ${state.user.email}` : "",
      state.user.phone ? `Phone: ${state.user.phone}` : "",
      state.shippingAddress ? `Location: ${state.shippingAddress}` : ""
    ].filter(Boolean).join("\n")
  ].join("\n\n");
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

function viewOrderConfirmed() {
  const order = state.lastOrder;
  if (!order) return viewHome();
  return `
    <div class="confirm-screen">
      <div class="confirm-mark">${icon("check")}</div>
      <h1>Send your order</h1>
      <p>Tap send in WhatsApp to complete your order. You can find it under Recent orders in your account.</p>
      <div class="confirm-code">Order <strong>#${order.code}</strong> · ${money(order.total)}</div>
      <a class="btn-primary" href="${escapeHtml(order.url)}" style="text-decoration:none;display:inline-block;margin-bottom:12px;">Open WhatsApp</a><br>
      <button class="btn-primary" data-nav="home">Continue shopping</button>
    </div>`;
}

function viewWishlist() {
  const items = products.filter(p => wishHas(p.id));
  return `
    <div class="page-heading"><h1>Your wishlist</h1><p>Pieces you're keeping an eye on.</p></div>
    ${items.length
      ? `<div class="block"><div class="product-grid">${items.map(productCard).join("")}</div></div>`
      : `<div class="cart-empty"><h2>Nothing saved yet.</h2><p>Tap the heart on any piece to save it here.</p><button class="btn-primary" data-nav="home">Browse the collection</button></div>`}
  `;
}

function viewAccount() {
  const name = state.user.name || 'Customer';
  const email = state.user.email || '';
  const phone = state.user.phone || 'Not provided';
  const initial = escapeHtml(name.trim().charAt(0).toUpperCase() || 'C');
  const avatar = state.user.avatar
    ? `<img src="${escapeHtml(state.user.avatar)}" data-profile-avatar="${escapeHtml(state.user.id || '')}" onerror="window.handleProfileAvatarError && window.handleProfileAvatarError(this)" alt="${escapeHtml(name)}">`
    : initial;
  return `
    <div class="profile-card">
      <div class="profile-avatar ${state.user.avatar ? 'has-image' : ''}">${avatar}</div>
      <div><h2>${escapeHtml(name)}</h2><p>${escapeHtml(email)}</p></div>
    </div>
    <nav class="menu-list">
      <button class="menu-row" data-nav="account-addresses">${icon("pin")}<span>Shipping addresses</span>${icon("chev")}</button>
      
      <button class="menu-row" data-nav="account-settings">${icon("gear")}<span>Settings</span>${icon("chev")}</button>
      <button class="menu-row" data-nav="support">${icon("mail")}<span>Support</span>${icon("chev")}</button>
    </nav>
    <div class="info-card">
      <div class="info-card-top"><h2>Personal information</h2></div>
      <div class="field-grid">
        <div><span>Full name</span><strong>${escapeHtml(name)}</strong></div>
        <div><span>Email address</span><strong>${escapeHtml(email)}</strong></div>
        <div><span>Phone number</span><strong>${escapeHtml(phone)}</strong></div>
      </div>
    </div>
    <div class="info-card">
      <div class="info-card-top"><h2>Recent orders</h2></div>
      <div>${recentOrdersList(10)}</div>
    </div>
  `;
}
function viewAddresses() {
  return `
    <div class="page-heading"><h1>Shipping addresses</h1></div>
    ${state.locationError ? `<div class="info-card"><div class="list-row"><div class="list-row-body"><p style="color:#b3261e;font-size:13px;">${escapeHtml(state.locationError)}</p><button class="btn-secondary" id="retryLocation" style="margin-top:8px;">Try again</button></div></div></div>` : ""}
    <div class="info-card">
      ${state.shippingAddress ? `
        <div class="list-row">
          <div class="list-row-icon">${icon("pin")}</div>
          <div class="list-row-body">
            <span class="tag-pill">Current location</span>
            <strong>${escapeHtml(state.user.name || "Customer")}</strong>
            <p>${escapeHtml(state.shippingAddress)}</p>
          </div>
        </div>` : ""}
      ${state.addresses.map(a => `
        <div class="list-row">
          <div class="list-row-icon">${icon("pin")}</div>
          <div class="list-row-body">
            ${a.tag ? `<span class="tag-pill">${a.tag}</span>` : ""}
            <strong>${escapeHtml(a.name)}</strong>
            <p>${escapeHtml(a.line1)}</p>
            <p>${escapeHtml(a.line2)}</p>
          </div>
          <div class="row-actions">
            <button data-edit-address="${a.id}">Edit</button>
            <button class="danger" data-delete-address="${a.id}">Delete</button>
          </div>
        </div>`).join("") || `${state.shippingAddress ? "" : `<p style="font-size:13px;color:var(--ink-soft)">No saved addresses yet.</p>`}`}
    </div>
    <div class="block" style="padding-top:14px;"><button class="btn-secondary btn-block" id="addAddress" ${locationBusy ? "disabled" : ""}>${locationBusy ? "Getting your location…" : "Use my current location"}</button></div>
  `;
}

function viewPayments() {
  return `
    <div class="page-heading"><h1>Payment methods</h1></div>
    <div class="info-card">
      ${state.payments.map(c => `
        <div class="list-row">
          <div class="list-row-icon">${icon("card")}</div>
          <div class="list-row-body">
            ${c.isDefault ? `<span class="tag-pill">Default</span>` : ""}
            <strong>${c.brand} •••• ${c.last4}</strong>
            <p>Expires ${c.exp}</p>
          </div>
          <div class="row-actions">
            ${c.isDefault ? "" : `<button data-default-payment="${c.id}">Make default</button>`}
            <button class="danger" data-delete-payment="${c.id}">Delete</button>
          </div>
        </div>`).join("") || `<p style="font-size:13px;color:var(--ink-soft)">No saved cards yet.</p>`}
    </div>
    <div class="block" style="padding-top:14px;"><button class="btn-secondary btn-block" id="addPayment">+ Add new card</button></div>
  `;
}

function viewSettings() {
  const rows = [
    ["orderUpdates", "Order updates", "Delivery and order status alerts"],
    ["newArrivals", "New arrivals", "Be first to see new collections"],
    ["promoEmails", "Promotional emails", "Offers, discounts and members' news"]
  ];
  return `
    <div class="page-heading"><h1>Settings</h1></div>
    <div class="info-card">
      ${rows.map(([key, label, desc]) => `
        <div class="toggle-row">
          <div><strong>${label}</strong><span>${desc}</span></div>
          <button class="switch ${state.settings[key] ? "on" : ""}" data-toggle="${key}" aria-label="Toggle ${label}"></button>
        </div>`).join("")}
    </div>
    <div class="block" style="padding-top:14px;"><button class="btn-secondary btn-block" id="signOut">Sign out</button></div>
  `;
}

const faqs = [
  ["How long does delivery take?", "Most pieces arrive within 2–5 business days. Made-to-order items ship in 4–6 weeks and you'll get tracking as soon as it's on the way."],
  ["What is your return policy?", "You have 14 days from delivery to return an item in its original condition for a full refund."],
  ["Do you offer white-glove delivery?", "Yes — large furniture pieces include complimentary white-glove delivery and setup."]
];

function viewSupport() {
  return `
    <div class="page-heading"><h1>Support</h1><p>We're here to help with anything, any time.</p></div>
    <div class="info-card">
      <a class="list-row" href="mailto:clarehilstyles@gmail.com">
        <span class="list-row-icon">${icon("mail")}</span>
        <span class="list-row-body"><strong>Email us</strong><p>clarehilstyles@gmail.com</p></span>
      </a>
      <a class="list-row" href="tel:08072349150">
        <span class="list-row-icon">${icon("phone")}</span>
        <span class="list-row-body"><strong>Call us</strong><p>08072349150</p></span>
      </a>
      <a class="list-row" href="https://wa.me/2348033296687" target="_blank" rel="noopener">
        <span class="list-row-icon">${icon("chat")}</span>
        <span class="list-row-body"><strong>WhatsApp</strong><p>+2348033296687</p></span>
      </a>
    </div>
    <div class="info-card">
      <div class="info-card-top"><h2>Frequently asked</h2></div>
      ${faqs.map((f, i) => `
        <div class="faq-item ${state.faqOpen === i ? "open" : ""}">
          <button class="faq-q" data-faq="${i}"><span>${f[0]}</span>${icon("chevDown")}</button>
          <div class="faq-a">${f[1]}</div>
        </div>`).join("")}
    </div>
  `;
}

function viewAbout() {
  return `
    <div class="page-heading"><h1>About Lumē</h1></div>
    <div class="info-card">
      <p style="font-size:13px;color:var(--ink-soft);line-height:1.7;">
        Lumē was founded on a simple idea: everyday spaces deserve considered design.
        Every piece in the collection is developed with Nuvé Studio, chosen for
        honest materials and quiet, lasting form rather than trend.
      </p>
    </div>
  `;
}

/* ---------------------------------------------------------------------- */
/* 7. Bindings                                                             */
/* ---------------------------------------------------------------------- */
function bindChrome() {
  on("[data-back]", "click", () => history.length > 1 ? history.back() : go(""));
  on("[data-nav]", "click", e => go(e.currentTarget.dataset.nav));
  on("[data-open-product]", "click", e => go("product/" + e.currentTarget.dataset.openProduct));
  $("#menuFab")?.addEventListener("click", () => $("#menuOverlay")?.classList.add("open"));
  $("#menuPopupClose")?.addEventListener("click", () => $("#menuOverlay")?.classList.remove("open"));
  $("#menuOverlay")?.addEventListener("click", e => {
    if (e.target === e.currentTarget) e.currentTarget.classList.remove("open");
  });
}

function bindHome() {
  $("#categoryToggle")?.addEventListener("click",()=>{state.categoryMenuOpen=!state.categoryMenuOpen;render();});
  $("#categoryPopup")?.addEventListener("click",e=>{if(e.target.id==="categoryPopup"){state.categoryMenuOpen=false;render();}});
  on("[data-cat]","click",e=>{state.query=e.currentTarget.dataset.cat;state.categoryMenuOpen=false;render();$("#shop")?.scrollIntoView({behavior:"smooth"});});
  on("[data-scroll-shop]", "click", () => $("#shop")?.scrollIntoView({ behavior: "smooth" }));
  $("#search")?.addEventListener("input", e => { state.query = e.target.value; render(); });
  on("[data-copy-promo]", "click", async () => {
    try { await navigator.clipboard.writeText(PROMO_CODE); toast("Promo code copied"); }
    catch { toast(`Your code is ${PROMO_CODE}`); }
  });
}

function bindDetail(p) {
  on("[data-img]", "click", e => { state.detailImage = Number(e.currentTarget.dataset.img); render(); });
  on("[data-color]", "click", e => { state.color = Number(e.currentTarget.dataset.color); render(); });
  on("[data-size]", "click", e => { state.size = Number(e.currentTarget.dataset.size); render(); });
  on("[data-qty]", "click", e => { state.quantity = Math.max(1, Math.min(99, state.quantity + Number(e.currentTarget.dataset.qty))); render(); });
  on("[data-tab]", "click", e => { state.tab = e.currentTarget.dataset.tab; render(); scrollTabsIntoView(); });
  $("#reviewsLink")?.addEventListener("click", () => { state.tab = "Reviews"; render(); scrollTabsIntoView(); });
  $("#expand")?.addEventListener("click", () => {
    $("#lightboxImg").src = p.images[state.detailImage % p.images.length];
    $("#lightbox").classList.add("open");
  });
  $("#closeLightbox")?.addEventListener("click", () => $("#lightbox").classList.remove("open"));
}

function scrollTabsIntoView() {
  $(".detail-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function bindCart() {
  $("#promo")?.addEventListener("input", e => { state.promoInput = e.target.value; });
  $("#promoBtn")?.addEventListener("click", () => {
    const code = state.promoInput.trim().toUpperCase();
    if (!code) { toast("Enter a promo code first"); return; }
    if (code === PROMO_CODE) { state.promoApplied = true; toast("Promo code applied — 10% off"); }
    else { state.promoApplied = false; toast("That code isn't valid"); }
    render();
  });
  $("#checkout")?.addEventListener("click", async e => {
    const button = e.currentTarget;
    if (!state.cart.length) { toast("Your bag is empty"); return; }
    if (!cartLines().length) { toast("Products are still loading, try again"); return; }
    const code = "LM-" + Math.floor(10000 + Math.random() * 89999);
    state.lastOrder = { code, total: cartTotal(), url: buildWhatsAppOrder(code) };
    button.disabled = true;
    const lines = cartLines();
    const order = {
      code, total: state.lastOrder.total, created_at: new Date().toISOString(),
      items: lines.map(({ line, item }) => ({
        id: item.id, name: item.name, price: item.price, quantity: line.quantity,
        // Embedded image data is too large to keep in the history.
        image: (item.images[0] || "").startsWith("data:") ? "" : (item.images[0] || ""),
        color: item.colorNames[line.color || 0] || "", size: item.sizes[line.size || 0] || ""
      }))
    };
    state.orders.unshift(order);
    writeLocalOrders();
    const ordered = new Set(lines.map(({ item }) => item.id));
    state.cart = state.cart.filter(l => !ordered.has(String(l.id)));
    saveShopState();
    state.promoApplied = false;
    state.promoInput = "";
    // Save online, but never keep the customer waiting more than 3 seconds.
    await Promise.race([uploadOrder(order).catch(err => console.warn(err)), new Promise(r => setTimeout(r, 3000))]);
    go("order-confirmed");
    window.location.href = state.lastOrder.url;
  });
}

function bindAddresses() {
  on("[data-delete-address]", "click", e => {
    state.addresses = state.addresses.filter(a => a.id !== Number(e.currentTarget.dataset.deleteAddress));
    toast("Address removed");
    render();
  });
  on("[data-edit-address]", "click", () => toast("Address editing opens here in the full app"));
  // Always fetches the user's real location. It never adds placeholder addresses.
  $("#addAddress")?.addEventListener("click", () => {
    requestShippingLocation(() => toast("Location updated"));
  });
}

function bindPayments() {
  on("[data-delete-payment]", "click", e => {
    state.payments = state.payments.filter(c => c.id !== Number(e.currentTarget.dataset.deletePayment));
    toast("Card removed");
    render();
  });
  on("[data-default-payment]", "click", e => {
    const id = Number(e.currentTarget.dataset.defaultPayment);
    state.payments.forEach(c => c.isDefault = c.id === id);
    toast("Default card updated");
    render();
  });
  $("#addPayment")?.addEventListener("click", () => {
    state.payments.push({ id: state.nextPaymentId++, brand: "Visa", last4: String(1000 + Math.floor(Math.random() * 8999)), exp: "12/29", isDefault: false });
    toast("Card added");
    render();
  });
}

function bindSettings() {
  on("[data-toggle]", "click", e => {
    const key = e.currentTarget.dataset.toggle;
    state.settings[key] = !state.settings[key];
    render();
  });
  $("#signOut")?.addEventListener("click", async () => { await window.sb.auth.signOut(); window.location.href = "auth_updated.html"; });
}

function bindSupport() {
  on("[data-faq]", "click", e => {
    const i = Number(e.currentTarget.dataset.faq);
    state.faqOpen = state.faqOpen === i ? null : i;
    render();
  });
}

function addToBag(id, qty = 1, options) {
  id = String(id);
  const item = product(id);
  if (!item) { toast("This product is no longer available"); return; }
  const line = state.cart.find(i => String(i.id) === id);
  if (line) line.quantity = Math.min(99, line.quantity + qty);
  else state.cart.push({ id, quantity: Math.min(99, qty), color: 0, size: 0 });
  if (options) Object.assign(state.cart.find(i => String(i.id) === id), options);
  saveShopState();
  toast(`${item.name} added to bag`);
  render();
}

function changeCartQty(id, delta) {
  id = String(id);
  const line = state.cart.find(i => String(i.id) === id);
  if (!line) return;
  line.quantity = Math.max(1, Math.min(99, line.quantity + delta));   // "Remove" is what deletes an item
  saveShopState();
  render();
}

function removeFromCart(id) {
  id = String(id);
  state.cart = state.cart.filter(i => String(i.id) !== id);
  saveShopState();
  toast("Item removed from bag");
  render();
}

function toggleWish(id) {
  id = String(id);
  if (state.wishlist.has(id)) { state.wishlist.delete(id); toast("Removed from wishlist"); }
  else { state.wishlist.add(id); toast("Added to wishlist"); }
  saveShopState();
  render();
}

// One click handler for the whole document. Because it doesn't depend on
// being re-attached after every redraw, these buttons keep working no matter
// how many pages the user visits or how long they stay.
document.addEventListener("click", e => {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;

  const wish = t.closest("[data-wish-id]");
  if (wish) { e.preventDefault(); toggleWish(wish.dataset.wishId); return; }

  const add = t.closest("[data-add]");
  if (add) { e.preventDefault(); addToBag(add.dataset.add); return; }

  const qtyBtn = t.closest("[data-cq]");
  if (qtyBtn) { e.preventDefault(); changeCartQty(qtyBtn.dataset.cid, Number(qtyBtn.dataset.cq)); return; }

  const rem = t.closest("[data-remove]");
  if (rem) { e.preventDefault(); removeFromCart(rem.dataset.remove); return; }

  // Product page buttons: the product is identified from the page address.
  const onProduct = location.hash.replace(/^#/, "").startsWith("product/");
  const pid = onProduct ? decodeURIComponent(location.hash.replace(/^#/, "").split("/")[1] || "") : "";
  if (pid && t.closest("#addBag")) { e.preventDefault(); addToBag(pid, state.quantity, { color: state.color, size: state.size }); return; }
  if (pid && t.closest("#wishToggle")) { e.preventDefault(); toggleWish(pid); return; }
});

/* ---------------------------------------------------------------------- */
/* 8. Router                                                               */
/* ---------------------------------------------------------------------- */
function resetProductOptions() {
  state.detailImage = 0;
  state.color = 0;
  state.size = 0;
  state.quantity = 1;
  state.tab = "Overview";
}

function renderView(hash) {

  if (hash.startsWith("product/")) {
    const p = product(hash.split("/")[1]);
    if (!p) { paint(`<main class="empty-state"><h2>Product not found</h2><p>This product is no longer available.</p></main>`, {back:true,title:"Product"}); return; }
    paint(viewDetail(p), { back: true, title: p.name });
    bindDetail(p);
  } else if (hash === "cart") {
    paint(viewCart(), { tab: "cart" });
    bindCart();
  } else if (hash === "order-confirmed") {
    paint(viewOrderConfirmed(), {});
  } else if (hash === "wishlist") {
    paint(viewWishlist(), { tab: "wishlist" });
  } else if (hash === "account") {
    paint(viewAccount(), { tab: "account" });
  } else if (hash === "account-addresses") {
    paint(viewAddresses(), { back: true, title: "Addresses" });
    bindAddresses();
  } else if (hash === "account-payments") {
    paint(viewPayments(), { back: true, title: "Payment methods" });
    bindPayments();
  } else if (hash === "account-settings") {
    paint(viewSettings(), { back: true, title: "Settings" });
    bindSettings();
  } else if (hash === "support") {
    paint(viewSupport(), { back: true, title: "Support" });
    bindSupport();
  } else if (hash === "about") {
    paint(viewAbout(), { back: true, title: "About" });
  } else {
    paint(viewHome(), { tab: "home" });
    bindHome();
  }
}

// Only a real page change jumps to the top. Re-renders caused by typing,
// tapping a button, toggling a setting etc. keep the scroll position and
// keep the cursor in the field the user was typing in.
let lastRenderedHash = null;
function render() {
  const hash = location.hash.replace(/^#/, "");
  const navigated = hash !== lastRenderedHash;
  lastRenderedHash = hash;

  const oldScreen = $(".screen");
  const keepWindowY = window.scrollY;
  const keepScreenY = oldScreen ? oldScreen.scrollTop : 0;

  const active = document.activeElement;
  const activeId = active && active.id && /^(INPUT|TEXTAREA)$/.test(active.tagName) ? active.id : "";
  let selStart = null, selEnd = null;
  if (activeId) { try { selStart = active.selectionStart; selEnd = active.selectionEnd; } catch (e) {} }

  try {
    renderView(hash);
  } catch (err) {
    console.error("Page failed to draw, showing a safe screen instead.", err);
    try {
      paint(`<div class="cart-empty"><h2>Something went wrong.</h2><p>This page couldn't be displayed.</p><button class="btn-primary" data-nav="home">Back to home</button></div>`, { tab: "home" });
    } catch (err2) { console.error(err2); }
  }

  if (navigated) {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    $(".screen")?.scrollTo({ top: 0, left: 0, behavior: "instant" });
  } else {
    window.scrollTo({ top: keepWindowY, left: 0, behavior: "instant" });
    $(".screen")?.scrollTo({ top: keepScreenY, left: 0, behavior: "instant" });
  }

  if (activeId) {
    const el = document.getElementById(activeId);
    if (el) {
      el.focus({ preventScroll: true });
      try { if (selStart != null) el.setSelectionRange(selStart, selEnd); } catch (e) {}
    }
  }
}

window.handleProfileAvatarError = function(img) {
  if (!img || img.dataset.avatarFallbackUsed === '1') return;
  img.dataset.avatarFallbackUsed = '1';
  const userId = img.dataset.profileAvatar || state.user?.id;
  const cached = userId ? window.getCachedProfile(userId) : null;
  const localAvatar = cached?.avatar_url || '';
  if (localAvatar && img.src !== localAvatar) {
    img.src = localAvatar;
    return;
  }
  img.style.display = 'none';
};

window.addEventListener("hashchange", () => {
  // Any real navigation (as opposed to tweaking color/size/qty in place,
  // which re-renders without changing the hash) should reset per-product
  // selection state — otherwise a color index picked on one product could
  // be out of range on the next.
  resetProductOptions();
  render();
});
(async function initApp(){
  const user = await window.requireAuth('auth_updated.html');
  if (!user) return;
  state.user.id = user.id;
  loadShopState();
  state.orders = readLocalOrders();
  try {
    const profile = await window.getCurrentProfile();
    if (profile) {
      state.user.id = user.id;
      state.user.name = profile.full_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'Customer';
      state.user.email = profile.email || user.email || '';
      state.user.phone = profile.phone || user.user_metadata?.phone || '';
      state.user.avatar = profile.avatar_url || user.user_metadata?.avatar_url || '';
      try { localStorage.setItem(window.profileCacheKey(user.id), JSON.stringify(profile)); } catch (e) {}
    }
  } catch (e) {
    console.warn('Profile load failed; using cached/auth profile when available.', e);
    const cached = window.getCachedProfile(user.id);
    state.user.id = user.id;
    state.user.name = cached?.full_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'Customer';
    state.user.email = cached?.email || user.email || '';
    state.user.phone = cached?.phone || user.user_metadata?.phone || '';
    state.user.avatar = cached?.avatar_url || user.user_metadata?.avatar_url || '';
  }
  render();
  await loadProductsFromSupabase();
  await loadOrders();
  // Don't redraw over a form the customer may be typing in.
  if (!document.activeElement || document.activeElement.tagName !== "INPUT") render();
})();
document.addEventListener("click",e=>{if(e.target.id==="retryLocation") requestShippingLocation();});
