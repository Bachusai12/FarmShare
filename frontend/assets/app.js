const API = "/api";
const tokenKey = "farmshare_token";
const savedEquipmentKey = "farmshare_saved_equipment";
let categories = [];
let currentUser = null;
let dashboardData = null;
let toastTimer;
let savedEquipmentIds = new Set(JSON.parse(localStorage.getItem(savedEquipmentKey) || "[]").map(Number));
let lastBrowseItems = [];
let showSavedOnly = false;
let ownerPanelSequence = 0;
let activeLanguage = "en";
const originalTextNodes = new WeakMap();
const originalAttributes = new WeakMap();
const iconBySlug = {
  tractors: "fa-tractor", harvesters: "fa-wheat-awn", rotavators: "fa-gears",
  cultivators: "fa-seedling", "water-pumps": "fa-droplet", sprayers: "fa-spray-can-sparkles",
  "seed-drills": "fa-seedling", "agricultural-tools": "fa-screwdriver-wrench"
};
const imageBySlug = {
  tractors: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcR5f-3ctll57Rp9s1eRt7NL62YLnVuaZFmXKCrzQDIAlA&s=10", harvesters: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQEhj5UlUUzAeRJ_2jhG7_7D308-fUVv9vmZs_i5-1XeQ&s=10",
  rotavators: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTKkw1XqIjACaNrYpw2mAGygB9vEcGwclxMc3nfoijKQw&s", cultivators: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcR99WmdJKMmsEOQwVUjZupwg8NPxw34Uj8uGlt_JNrzyA&s=10",
  "water-pumps": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcT5vJ2jgMIleD4Q-wAM9G-rZY2uMMZnvrHQF1XQ9W7Vwg&s=10", sprayers: "https://5.imimg.com/data5/SELLER/Default/2026/1/573867517/JF/TV/VU/123399924/agricultural-manual-spray-pump-500x500.png",
  "seed-drills": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTV2LmuFWHMPTQsY6k0GuBTU0hzNEP0ErKCd4QhEtv_AA&s=10", "agricultural-tools": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQmI1mHTrkz4FmWJ9U3Unuw_6L9KZYVWlbAU01l6VI70A&s=10"
};

function categoryImageUrl(slug, width = 900) {
  const image = imageBySlug[slug] || imageBySlug["agricultural-tools"];
  return image.startsWith("http") ? image : `https://images.unsplash.com/${image}?auto=format&fit=crop&w=${width}&q=80`;
}

function showToast(message, isError = false) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 3800);
}

function translatePage(language) {
  const dictionary = window.FarmShareTranslations?.[language] || {};
  activeLanguage = language;
  document.documentElement.lang = language;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const original = originalTextNodes.get(node) ?? node.nodeValue.trim();
    if (!original) continue;
    if (!originalTextNodes.has(node)) originalTextNodes.set(node, original);
    const leading = node.nodeValue.match(/^\s*/)?.[0] || "";
    const trailing = node.nodeValue.match(/\s*$/)?.[0] || "";
    const translated = language === "en" ? original : (dictionary[original] || original);
    if (node.nodeValue !== `${leading}${translated}${trailing}`) node.nodeValue = `${leading}${translated}${trailing}`;
  }
  document.querySelectorAll("input[placeholder], textarea[placeholder], [aria-label], [title]").forEach(element => {
    ["placeholder", "aria-label", "title"].forEach(attribute => {
      if (!element.hasAttribute(attribute)) return;
      let originals = originalAttributes.get(element);
      if (!originals) { originals = {}; originalAttributes.set(element, originals); }
      if (originals[attribute] === undefined) originals[attribute] = element.getAttribute(attribute);
      const original = originals[attribute];
      const translated = language === "en" ? original : (dictionary[original] || original);
      if (element.getAttribute(attribute) !== translated) element.setAttribute(attribute, translated);
    });
  });
  localStorage.setItem("farmshare_language", language);
}

function setupLanguageSelector() {
  const toggle = document.getElementById("translateToggle");
  const menu = document.getElementById("translateMenu");
  toggle.addEventListener("click", () => {
    const isOpen = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!isOpen));
    menu.hidden = isOpen;
  });
  menu.addEventListener("click", event => {
    const option = event.target.closest("[data-language]");
    if (!option) return;
    translatePage(option.dataset.language);
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    toggle.focus();
  });
  document.addEventListener("click", event => {
    if (!event.target.closest(".translate-menu-wrap")) {
      menu.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
    }
  });
  const savedLanguage = localStorage.getItem("farmshare_language");
  if (savedLanguage && (savedLanguage === "en" || window.FarmShareTranslations?.[savedLanguage])) translatePage(savedLanguage);
  const observer = new MutationObserver(() => translatePage(activeLanguage));
  observer.observe(document.body, {childList:true, characterData:true, subtree:true});
}

function setupMoreMenu() {
  const toggle = document.getElementById("navMoreToggle");
  const menu = document.getElementById("navMoreMenu");
  const close = () => {
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
  };
  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!open));
    menu.hidden = open;
  });
  menu.addEventListener("click", event => {
    if (event.target.closest("[data-page-link]")) close();
  });
  document.addEventListener("click", event => {
    if (!event.target.closest(".nav-more-wrap")) close();
  });
}

function weatherCondition(code) {
  if (code === 0) return {label:"Clear sky", icon:"fa-sun"};
  if ([1, 2, 3].includes(code)) return {label:"Partly cloudy", icon:"fa-cloud-sun"};
  if ([45, 48].includes(code)) return {label:"Foggy", icon:"fa-smog"};
  if ([51, 53, 55, 56, 57].includes(code)) return {label:"Drizzle", icon:"fa-cloud-rain"};
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return {label:"Rain", icon:"fa-cloud-showers-heavy"};
  if ([71, 73, 75, 77, 85, 86].includes(code)) return {label:"Snow", icon:"fa-snowflake"};
  if ([95, 96, 99].includes(code)) return {label:"Thunderstorm", icon:"fa-cloud-bolt"};
  return {label:"Current conditions", icon:"fa-cloud"};
}

function loadLocalWeather() {
  const button = document.getElementById("weatherButton");
  const summary = document.getElementById("weatherSummary");
  if (!navigator.geolocation) {
    summary.textContent = "Location is not available in this browser.";
    return;
  }
  button.disabled = true;
  summary.textContent = "Finding your local weather…";
  navigator.geolocation.getCurrentPosition(async position => {
    try {
      const query = new URLSearchParams({
        latitude:position.coords.latitude,
        longitude:position.coords.longitude,
        current:"temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
        timezone:"auto",
      });
      const response = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`);
      if (!response.ok) throw new Error("Weather service is unavailable right now.");
      const data = await response.json();
      const current = data.current;
      if (!current) throw new Error("Weather details could not be found for this location.");
      const condition = weatherCondition(current.weather_code);
      const phrases = window.FarmShareTranslations?.[activeLanguage] || {};
      const localText = phrase => phrases[phrase] || phrase;
      document.getElementById("weatherIcon").className = `fa-solid ${condition.icon}`;
      summary.textContent = `${Math.round(current.temperature_2m)}°C · ${localText(condition.label)} · ${localText("Feels like")} ${Math.round(current.apparent_temperature)}°C · ${localText("Wind")} ${Math.round(current.wind_speed_10m)} km/h`;
    } catch (error) {
      summary.textContent = error.message || "Could not load local weather. Please try again.";
    } finally {
      button.disabled = false;
    }
  }, error => {
    summary.textContent = error.code === error.PERMISSION_DENIED
      ? "Allow location access in your browser to see local weather."
      : "Could not find your location. Please try again.";
    button.disabled = false;
  }, {enableHighAccuracy:false, timeout:10000, maximumAge:600000});
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = localStorage.getItem(tokenKey);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API}${path}`, {...options, headers});
  if (response.status === 204) return null;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token) {
      localStorage.removeItem(tokenKey);
      currentUser = null;
      updateNav();
    }
    const detail = body.detail;
    throw new Error(Array.isArray(detail) ? detail.map(item => item.msg).join(", ") : (detail || "Something went wrong. Please try again."));
  }
  return body;
}

function updateNav() {
  const actions = document.getElementById("navActions");
  actions.innerHTML = currentUser
    ? `<span class="nav-user">Hi, ${escapeHtml(currentUser.full_name.split(" ")[0])}</span><a class="btn btn-outline-green" href="#dashboard" data-page-link="dashboard">My dashboard</a>`
    : `<a class="btn btn-outline-green" href="#auth" data-page-link="auth" data-auth-mode="login">Sign in</a><a class="btn btn-primary" href="#auth" data-page-link="auth" data-auth-mode="register">Join FarmShare</a>`;
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[char]));
}

function navigate(page) {
  if ((page === "list" || page === "dashboard") && !currentUser) {
    page = "auth";
    if (location.hash !== "#auth") location.hash = "#auth";
  }
  const selected = document.querySelector(`[data-page="${page}"]`);
  if (!selected) return;
  document.querySelectorAll(".page[data-page]").forEach(node => node.classList.toggle("active", node === selected));
  document.querySelectorAll("[data-page-link]").forEach(link => link.classList.toggle("active", link.dataset.pageLink === page));
  document.getElementById("mainNav").classList.remove("show");
  window.scrollTo({top: 0, behavior: "smooth"});
  if (page === "browse") loadEquipment();
  if (page === "dashboard" && currentUser) loadDashboard();
  if (page === "auth") setAuthMode(location.hash.includes("register") ? "register" : "login");
}

function setAuthMode(mode) {
  const register = mode === "register";
  document.getElementById("registerForm").classList.toggle("d-none", !register);
  document.getElementById("loginForm").classList.toggle("d-none", register);
  document.querySelectorAll("[data-auth-tab]").forEach(button => button.classList.toggle("active", button.dataset.authTab === mode));
}

function setupPasswordToggles() {
  document.querySelectorAll('input[type="password"]').forEach(input => {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "password-toggle";
    toggle.textContent = "Show password";
    toggle.setAttribute("aria-controls", input.id || (input.id = `password-${Math.random().toString(36).slice(2)}`));
    toggle.setAttribute("aria-pressed", "false");
    toggle.addEventListener("click", () => {
      const visible = input.type === "password";
      input.type = visible ? "text" : "password";
      toggle.textContent = visible ? "Hide password" : "Show password";
      toggle.setAttribute("aria-pressed", String(visible));
    });
    input.insertAdjacentElement("afterend", toggle);
  });
}

function categoryOptions() {
  const options = categories.map(category => `<option value="${category.id}">${escapeHtml(category.name)}</option>`).join("");
  document.getElementById("filterCategory").insertAdjacentHTML("beforeend", options);
  document.getElementById("listCategory").insertAdjacentHTML("beforeend", options);
  document.getElementById("editCategory").insertAdjacentHTML("beforeend", options);
}

async function loadCategories() {
  try {
    categories = await api("/categories");
    categoryOptions();
    document.getElementById("categoryGrid").innerHTML = categories.map(category => {
      const photo = categoryImageUrl(category.slug, 650);
      return `<article class="category-card" tabindex="0" role="button" data-category-id="${category.id}" aria-label="Browse ${escapeHtml(category.name)}"><img loading="lazy" src="${escapeHtml(photo)}" alt=""><div class="category-card-content"><h3>${escapeHtml(category.name)}</h3><i class="fa-solid ${iconBySlug[category.slug] || "fa-screwdriver-wrench"}"></i></div></article>`;
    }).join("");
  } catch (error) {
    document.getElementById("categoryGrid").innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

function equipmentCard(item) {
  const image = item.image_url
    ? `<img loading="lazy" src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}">`
    : `<img loading="lazy" src="${escapeHtml(categoryImageUrl(item.category.slug, 900))}" alt="${escapeHtml(item.category.name)} equipment">`;
  const saved = savedEquipmentIds.has(Number(item.id));
  const ownerPanelId = `ownerDetails-${item.id}-${++ownerPanelSequence}`;
  return `<article class="equipment-card"><div class="equipment-image"><button type="button" class="equipment-photo-button" data-view-equipment="${item.id}" aria-label="View ${escapeHtml(item.name)} details">${image}</button><span class="equipment-badge">${escapeHtml(item.category.name)}</span><button type="button" class="save-equipment${saved ? " saved" : ""}" data-save-equipment="${item.id}" aria-label="${saved ? "Remove from" : "Save to"} favorites" aria-pressed="${saved}"><i class="fa-${saved ? "solid" : "regular"} fa-heart" aria-hidden="true"></i></button></div>
    <div class="equipment-info">
    <button type="button" class="owner-details-toggle" data-owner-details="${item.id}" aria-expanded="false" aria-controls="${ownerPanelId}"><i class="fa-regular fa-user me-2" aria-hidden="true"></i>Show owner details</button>
    <div class="owner-details-panel" id="${ownerPanelId}" hidden><div><b>Name:</b> ${escapeHtml(item.owner.full_name)}</div>${item.owner.contact_phone ? `<div><b>Phone:</b> <a href="tel:${escapeHtml(item.owner.contact_phone)}">${escapeHtml(item.owner.contact_phone)}</a></div>` : `<div><b>Phone:</b> Not shared</div>`}<div><b>Village:</b> ${escapeHtml(item.owner.village)}</div></div>
    <div class="equipment-topline"><h3>${escapeHtml(item.name)}</h3><span class="category-tag">Available</span></div>
    <div class="equipment-rating" aria-label="${item.review_count ? `${Number(item.average_rating).toFixed(1)} out of 5 from ${item.review_count} reviews` : "No customer reviews yet"}">${item.review_count ? `<span aria-hidden="true">★</span> ${Number(item.average_rating).toFixed(1)} <small>(${item.review_count} ${item.review_count === 1 ? "review" : "reviews"})</small>` : `<small>No customer reviews yet</small>`}</div>
    <div class="equipment-location"><i class="fa-solid fa-location-dot"></i>${escapeHtml(item.location)}</div>
    <div class="price-line"><div class="price-item"><small>HOURLY RATE</small><b>₹${Number(item.hourly_price).toLocaleString("en-IN")} <span>/ hr</span></b></div><div class="price-item"><small>DAILY RATE</small><b>₹${Number(item.daily_price).toLocaleString("en-IN")} <span>/ day</span></b></div></div>
    <div class="equipment-action"><button type="button" class="btn btn-outline-green" data-view-equipment="${item.id}">View details</button><button type="button" class="btn btn-primary" data-book-equipment="${item.id}">Book now</button></div></div></article>`;
}

async function loadEquipment(target = "browseGrid", filters = {}) {
  const grid = document.getElementById(target);
  if (!grid) return;
  grid.innerHTML = `<div class="loading-note">Finding equipment near you…</div>`;
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ""));
  try {
    let items = await api(`/equipment${query.size ? `?${query}` : ""}`);
    if (target === "browseGrid") {
      lastBrowseItems = items;
      const sort = filters.sort || "newest";
      items = [...items].sort((a, b) => sort === "hourly-asc" ? Number(a.hourly_price) - Number(b.hourly_price) : sort === "hourly-desc" ? Number(b.hourly_price) - Number(a.hourly_price) : new Date(b.created_at) - new Date(a.created_at));
      if (showSavedOnly) items = items.filter(item => savedEquipmentIds.has(Number(item.id)));
      document.getElementById("resultsLine").textContent = showSavedOnly ? `${items.length} saved ${items.length === 1 ? "listing" : "listings"}` : `${items.length} ${items.length === 1 ? "listing" : "listings"} found`;
    }
    grid.innerHTML = items.length ? items.map(equipmentCard).join("") : `<div class="empty-state">${showSavedOnly && target === "browseGrid" ? "No saved equipment yet. Tap the heart on a listing to save it." : "No equipment matches those filters yet. Try another location or category."}</div>`;
  } catch (error) {
    grid.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

function searchFilters(formId) {
  const form = document.getElementById(formId);
  const data = new FormData(form);
  const filters = {};
  if (data.get("q")) filters.q = data.get("q").trim();
  if (data.get("location")) filters.location = data.get("location").trim();
  if (data.get("category_id")) filters.category_id = data.get("category_id");
  if (data.get("max_price")) filters.max_price = data.get("max_price");
  if (data.get("sort")) filters.sort = data.get("sort");
  return filters;
}

function serializeForm(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function handleLogin(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const result = await api("/auth/login", {method:"POST", body:JSON.stringify(serializeForm(form))});
    localStorage.setItem(tokenKey, result.access_token);
    currentUser = result.user;
    updateNav();
    form.reset();
    showToast(`Welcome back, ${currentUser.full_name.split(" ")[0]}!`);
    location.hash = "#dashboard";
    navigate("dashboard");
  } catch (error) { showToast(error.message, true); }
  finally { button.disabled = false; }
}

async function handleRegister(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = serializeForm(form);
  if (values.password !== values.confirm_password) {
    showToast("Your passwords don't match.", true);
    return;
  }
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const result = await api("/auth/register", {method:"POST", body:JSON.stringify(values)});
    localStorage.setItem(tokenKey, result.access_token);
    currentUser = result.user;
    updateNav();
    form.reset();
    showToast("Your FarmShare account is ready.");
    location.hash = "#dashboard";
    navigate("dashboard");
  } catch (error) { showToast(error.message, true); }
  finally { button.disabled = false; }
}

async function createEquipment(event) {
  event.preventDefault();
  if (!currentUser) {
    showToast("Sign in to list your equipment.", true);
    location.hash = "#auth";
    navigate("auth");
    return;
  }
  const form = event.currentTarget;
  const data = new FormData(form);
  data.set("available", form.elements.available.checked ? "true" : "false");
  data.set("show_contact", form.elements.show_contact.checked ? "true" : "false");
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await api("/equipment", {method:"POST", body:data});
    form.reset();
    document.getElementById("equipmentPhotoPreview").classList.add("d-none");
    document.getElementById("equipmentPhotoPreview").removeAttribute("src");
    form.elements.available.checked = true;
    showToast("Your equipment listing is live.");
    location.hash = "#dashboard";
    navigate("dashboard");
  } catch (error) { showToast(error.message, true); }
  finally { button.disabled = false; }
}

function previewEquipmentPhoto(input) {
  const preview = document.getElementById("equipmentPhotoPreview");
  if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
  const file = input.files && input.files[0];
  if (!file) {
    preview.classList.add("d-none");
    preview.removeAttribute("src");
    delete preview.dataset.objectUrl;
    return;
  }
  const objectUrl = URL.createObjectURL(file);
  preview.dataset.objectUrl = objectUrl;
  preview.src = objectUrl;
  preview.classList.remove("d-none");
}

async function uploadEquipmentPhoto(id, input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const form = new FormData();
  form.append("image", file);
  try {
    const updated = await api(`/equipment/${id}/image`, {method:"POST", body:form});
    const item = dashboardData.equipment.find(equipment => equipment.id === id);
    if (item) item.image_url = updated.image_url;
    showToast("Equipment photo updated.");
    dashboardTab("equipment");
  } catch (error) {
    showToast(error.message, true);
  } finally {
    input.value = "";
  }
}

async function submitContact(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const result = await api("/contact", {method:"POST", body:JSON.stringify(serializeForm(form))});
    form.reset();
    showToast(result.message);
  } catch (error) { showToast(error.message, true); }
  finally { button.disabled = false; }
}

function formatDate(value) {
  return new Date(value).toLocaleString("en-IN", {dateStyle:"medium", timeStyle:"short"});
}

async function bookEquipment(id) {
  if (!currentUser) {
    showToast("Sign in or create an account to request a booking.");
    location.hash = "#auth";
    navigate("auth");
    return;
  }
  try {
    const item = await api(`/equipment/${id}`);
    const detailsElement = document.getElementById("equipmentModal");
    const detailsModal = bootstrap.Modal.getInstance(detailsElement);
    if (detailsModal && detailsElement.classList.contains("show")) {
      await new Promise(resolve => {
        detailsElement.addEventListener("hidden.bs.modal", resolve, {once:true});
        detailsModal.hide();
      });
    }
    const form = document.getElementById("bookingForm");
    form.reset();
    form.elements.equipment_id.value = item.id;
    document.getElementById("bookingModalTitle").textContent = `Book ${item.name}`;
    const soon = new Date(Date.now() + 86400000);
    soon.setMinutes(0, 0, 0);
    const later = new Date(soon.getTime() + 3600000);
    const asLocalInput = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}T${String(date.getHours()).padStart(2,"0")}:${String(date.getMinutes()).padStart(2,"0")}`;
    form.elements.start_at.min = asLocalInput(new Date());
    form.elements.start_at.value = asLocalInput(soon);
    form.elements.end_at.min = asLocalInput(later);
    form.elements.end_at.value = asLocalInput(later);
    document.getElementById("bookingEstimate").textContent = "Choose your rental time";
    document.getElementById("bookingSubmit").disabled = false;
    bootstrap.Modal.getOrCreateInstance(document.getElementById("bookingModal")).show();
    await refreshBookingEstimate();
  } catch (error) { showToast(error.message, true); }
}

async function showEquipmentDetails(id) {
  try {
    const item = await api(`/equipment/${id}`);
    document.getElementById("equipmentModalTitle").textContent = item.name;
    document.getElementById("equipmentDetails").innerHTML = `
      <img class="detail-image" src="${escapeHtml(item.image_url || categoryImageUrl(item.category.slug, 1000))}" alt="${escapeHtml(item.name)}">
      <span class="category-tag">${escapeHtml(item.category.name)}</span>
      <div class="seller-details"><span><b>Name:</b> ${escapeHtml(item.owner.full_name)}</span>${item.owner.contact_phone ? `<a class="btn btn-outline-green" href="tel:${escapeHtml(item.owner.contact_phone)}"><i class="fa-solid fa-phone me-2" aria-hidden="true"></i><b>Phone:</b> ${escapeHtml(item.owner.contact_phone)}</a>` : `<span><b>Phone:</b> Not shared</span>`}<span><b>Village:</b> ${escapeHtml(item.owner.village)}</span></div>
      <div class="equipment-rating">${item.review_count ? `<span aria-hidden="true">★</span> ${Number(item.average_rating).toFixed(1)} from ${item.review_count} customer ${item.review_count === 1 ? "review" : "reviews"}` : "No customer reviews yet"}</div>
      <p class="detail-description">${escapeHtml(item.description)}</p>
      <div class="detail-location"><i class="fa-solid fa-location-dot"></i>${escapeHtml(item.location)} · Listed by ${escapeHtml(item.owner.full_name)}</div>
      <div class="booking-estimate"><span>Hourly rate</span><b>₹${Number(item.hourly_price).toLocaleString("en-IN")}</b></div>
      <div class="booking-estimate mt-2"><span>Daily rate</span><b>₹${Number(item.daily_price).toLocaleString("en-IN")}</b></div>`;
    const button = document.getElementById("detailBookButton");
    button.dataset.bookEquipment = String(item.id);
    bootstrap.Modal.getOrCreateInstance(document.getElementById("equipmentModal")).show();
  } catch (error) {
    showToast(error.message, true);
  }
}

async function refreshBookingEstimate() {
  const form = document.getElementById("bookingForm");
  const start = form.elements.start_at.value;
  const end = form.elements.end_at.value;
  const estimate = document.getElementById("bookingEstimate");
  const submit = document.getElementById("bookingSubmit");
  if (!start || !end || new Date(end) <= new Date(start)) {
    estimate.textContent = "End time must be after start time";
    submit.disabled = true;
    return;
  }
  submit.disabled = true;
  estimate.textContent = "Calculating…";
  try {
    const quote = await api("/bookings/price", {method:"POST", body:JSON.stringify({
      equipment_id:Number(form.elements.equipment_id.value),
      start_at:new Date(start).toISOString(),
      end_at:new Date(end).toISOString(),
      rental_type:form.elements.rental_type.value
    })});
    estimate.textContent = `₹${Number(quote.total_price).toLocaleString("en-IN")}`;
    submit.disabled = false;
  } catch (error) {
    estimate.textContent = error.message;
    submit.disabled = true;
  }
}

async function submitBooking(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const start = new Date(form.elements.start_at.value);
  const end = new Date(form.elements.end_at.value);
  if (end <= start) {
    showToast("The end time must be after the start time.", true);
    return;
  }
  const submit = document.getElementById("bookingSubmit");
  submit.disabled = true;
  try {
    await api("/bookings", {method:"POST", body:JSON.stringify({
      equipment_id:Number(form.elements.equipment_id.value),
      start_at:start.toISOString(),
      end_at:end.toISOString(),
      rental_type:form.elements.rental_type.value
    })});
    bootstrap.Modal.getOrCreateInstance(document.getElementById("bookingModal")).hide();
    showToast("Booking request sent. The equipment owner will review it.");
  } catch (error) {
    showToast(error.message, true);
  } finally {
    submit.disabled = false;
  }
}

function bookingRow(booking, incoming = false) {
  const date = `${formatDate(booking.start_at)} – ${formatDate(booking.end_at)}`;
  const otherParty = incoming ? `Request from ${escapeHtml(booking.renter_name)}` : `Owner: ${escapeHtml(booking.owner_name)}`;
  const canDecide = incoming && booking.status === "pending";
  const canCancel = ["pending", "accepted"].includes(booking.status);
  const canReview = booking.renter_id === currentUser.id && booking.status === "accepted" && new Date(booking.end_at) < new Date() && !booking.reviewed;
  return `<div class="request-row"><div class="request-main"><b>${escapeHtml(booking.equipment_name)} <span class="status-pill ${escapeHtml(booking.status)}">${escapeHtml(booking.status)}</span></b><span>${otherParty} · ${date}</span><small>${escapeHtml(booking.rental_type)} rental · ₹${Number(booking.total_price).toLocaleString("en-IN")}</small></div><div class="request-actions">${canDecide ? `<button class="btn btn-primary" data-decision="accept" data-booking-id="${booking.id}">Accept</button><button class="btn btn-outline-green" data-decision="reject" data-booking-id="${booking.id}">Decline</button>` : ""}${canCancel ? `<button class="btn btn-outline-green" data-cancel-booking="${booking.id}">Cancel</button>` : ""}${canReview ? `<button class="btn btn-outline-green" data-review-booking="${booking.id}">Leave review</button>` : ""}</div></div>`;
}

function dashboardTab(name) {
  document.querySelectorAll(".dashboard-tab").forEach(tab => tab.classList.toggle("active", tab.dataset.dashboardTab === name));
  const content = document.getElementById("dashboardContent");
  if (!dashboardData) return;
  if (name === "requests") {
    const requests = dashboardData.incoming_requests;
    content.innerHTML = requests.length ? requests.map(item => bookingRow(item, true)).join("") : `<div class="empty-state">No rental requests yet. Your incoming requests will show up here.</div>`;
  } else if (name === "bookings") {
    const bookings = dashboardData.bookings.filter(item => item.renter_id === currentUser.id);
    content.innerHTML = bookings.length ? bookings.map(item => bookingRow(item)).join("") : `<div class="empty-state">You haven't requested any rentals yet. <a class="text-link" href="#browse" data-page-link="browse">Browse equipment</a></div>`;
  } else if (name === "history") {
    const history = dashboardData.bookings.filter(item =>
      (item.renter_id === currentUser.id || item.owner_id === currentUser.id) &&
      (["rejected", "cancelled", "completed"].includes(item.status) || new Date(item.end_at) < new Date())
    );
    content.innerHTML = history.length ? history.map(item => bookingRow(item, item.owner_id === currentUser.id)).join("") : `<div class="empty-state">Completed and resolved bookings will appear here.</div>`;
  } else if (name === "equipment") {
    const items = dashboardData.equipment;
    content.innerHTML = items.length ? items.map(item => `<div class="dashboard-equipment">${item.image_url ? `<img src="${escapeHtml(item.image_url)}" alt="">` : `<div class="equipment-mini-placeholder"><i class="fa-solid ${iconBySlug[item.category.slug] || "fa-tractor"}"></i></div>`}<div><b>${escapeHtml(item.name)}</b><span>${escapeHtml(item.category.name)} · ${escapeHtml(item.location)} · ₹${Number(item.hourly_price).toLocaleString("en-IN")}/hr</span></div><span class="status-pill ${item.available ? "accepted" : "cancelled"}">${item.available ? "available" : "unavailable"}</span><div class="request-actions"><button class="btn btn-outline-green" data-toggle-availability="${item.id}" data-next-availability="${!item.available}">${item.available ? "Pause" : "Make available"}</button><button class="btn btn-outline-green" data-edit-equipment="${item.id}">Edit</button><button class="btn btn-outline-green" data-delete-equipment="${item.id}">Delete</button></div></div>`).join("") : `<div class="empty-state">You haven't listed any equipment. <a class="text-link" href="#list" data-page-link="list">Add a listing</a></div>`;
    content.querySelectorAll(".dashboard-equipment").forEach((row, index) => {
      const photo = row.querySelector("img, .equipment-mini-placeholder");
      if (!photo) return;
      const item = items[index];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "dashboard-photo-upload";
      button.dataset.uploadImage = String(item.id);
      button.setAttribute("aria-label", `Change photo for ${item.name}`);
      if (photo.tagName === "IMG") button.appendChild(photo);
      else {
        const image = document.createElement("img");
        image.src = categoryImageUrl(item.category.slug, 220);
        image.alt = "";
        button.appendChild(image);
      }
      const label = document.createElement("span");
      label.textContent = "Change photo";
      button.appendChild(label);
      row.replaceChild(button, photo);
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/jpeg,image/png,image/webp";
      input.setAttribute("capture", "environment");
      input.className = "d-none";
      input.dataset.equipmentImageInput = String(item.id);
      row.appendChild(input);
    });
  } else {
    const user = dashboardData.user;
    content.innerHTML = `<div class="profile-grid">${[["Full name",user.full_name],["Email",user.email],["Mobile",user.mobile],["Village",user.village],["District",user.district],["State",user.state]].map(([label,value]) => `<div class="profile-field"><small>${label}</small><b>${escapeHtml(value)}</b></div>`).join("")}</div>`;
  }
}

async function loadDashboard() {
  try {
    dashboardData = await api("/dashboard");
    currentUser = dashboardData.user;
    updateNav();
    document.getElementById("dashboardGreeting").textContent = `Hello, ${currentUser.full_name.split(" ")[0]}`;
    document.getElementById("dashboardStats").innerHTML = `<div class="stat-card"><span>My equipment</span><b>${dashboardData.equipment.length}</b></div><div class="stat-card"><span>Incoming requests</span><b>${dashboardData.incoming_requests.filter(item => item.status === "pending").length}</b></div><div class="stat-card"><span>Confirmed rental value</span><b>₹${Number(dashboardData.earnings).toLocaleString("en-IN")}</b></div>`;
    const activeTab = document.querySelector(".dashboard-tab.active")?.dataset.dashboardTab || "requests";
    dashboardTab(activeTab);
  } catch (error) {
    if (localStorage.getItem(tokenKey)) showToast(error.message, true);
    location.hash = "#auth";
    navigate("auth");
  }
}

async function decideBooking(id, decision) {
  try {
    await api(`/bookings/${id}/decision?decision=${decision}`, {method:"POST"});
    showToast(decision === "accept" ? "Booking accepted." : "Booking request declined.");
    await loadDashboard();
  } catch (error) { showToast(error.message, true); }
}

async function cancelBooking(id) {
  if (!confirm("Cancel this booking request?")) return;
  try {
    await api(`/bookings/${id}/cancel`, {method:"POST"});
    showToast("Booking cancelled.");
    await loadDashboard();
  } catch (error) { showToast(error.message, true); }
}

async function toggleAvailability(id, available) {
  try {
    await api(`/equipment/${id}`, {method:"PATCH", body:JSON.stringify({available})});
    showToast(available ? "Your listing is available again." : "Your listing is paused.");
    await loadDashboard();
  } catch (error) { showToast(error.message, true); }
}

function editEquipment(id) {
  const item = dashboardData?.equipment.find(listing => listing.id === id);
  if (!item) {
    showToast("That equipment listing could not be found.", true);
    return;
  }
  const form = document.getElementById("equipmentEditForm");
  form.elements.equipment_id.value = item.id;
  form.elements.name.value = item.name;
  form.elements.category_id.value = item.category.id;
  form.elements.description.value = item.description;
  form.elements.location.value = item.location;
  form.elements.hourly_price.value = item.hourly_price;
  form.elements.daily_price.value = item.daily_price;
  form.elements.show_contact.checked = item.show_contact;
  bootstrap.Modal.getOrCreateInstance(document.getElementById("equipmentEditModal")).show();
}

async function saveEquipmentChanges(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const id = Number(form.elements.equipment_id.value);
  const payload = {
    name:form.elements.name.value.trim(),
    category_id:Number(form.elements.category_id.value),
    description:form.elements.description.value.trim(),
    location:form.elements.location.value.trim(),
    hourly_price:Number(form.elements.hourly_price.value),
    daily_price:Number(form.elements.daily_price.value),
    show_contact:form.elements.show_contact.checked
  };
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await api(`/equipment/${id}`, {method:"PATCH", body:JSON.stringify(payload)});
    bootstrap.Modal.getOrCreateInstance(document.getElementById("equipmentEditModal")).hide();
    showToast("Your equipment listing has been updated.");
    await loadDashboard();
  } catch (error) {
    showToast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function deleteEquipment(id) {
  if (!confirm("Remove this equipment listing? Listings with booking history must be kept and can be paused instead.")) return;
  try {
    await api(`/equipment/${id}`, {method:"DELETE"});
    showToast("Equipment listing removed.");
    await loadDashboard();
  } catch (error) {
    showToast(error.message, true);
  }
}

function startReview(id) {
  const form = document.getElementById("reviewForm");
  form.reset();
  form.elements.booking_id.value = id;
  bootstrap.Modal.getOrCreateInstance(document.getElementById("reviewModal")).show();
}

async function submitReview(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const id = Number(form.elements.booking_id.value);
  const payload = {rating:Number(form.elements.rating.value), comment:form.elements.comment.value.trim()};
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await api(`/bookings/${id}/review`, {method:"POST", body:JSON.stringify(payload)});
    bootstrap.Modal.getOrCreateInstance(document.getElementById("reviewModal")).hide();
    showToast("Thank you — your review has been shared with the community.");
    await loadDashboard();
    await loadTestimonials();
  } catch (error) {
    showToast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function loadTestimonials() {
  const grid = document.getElementById("testimonialsGrid");
  try {
    const reviews = await api("/reviews?limit=6");
    grid.innerHTML = reviews.length ? reviews.map(review => `<article class="story-card"><div class="testimonial-stars" aria-label="${review.rating} out of 5 stars">${"★".repeat(review.rating)}${"☆".repeat(5-review.rating)}</div><p class="testimonial-quote">“${escapeHtml(review.comment)}”</p><h3>${escapeHtml(review.reviewer_name)}</h3><span class="story-tag">${escapeHtml(review.reviewer_village)} · Rented ${escapeHtml(review.equipment_name)}</span></article>`).join("") : `<div class="empty-state">Farmer reviews will appear here as rentals are completed.</div>`;
  } catch (error) {
    grid.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

async function startApp() {
  setupLanguageSelector();
  setupMoreMenu();
  document.getElementById("weatherButton").addEventListener("click", loadLocalWeather);
  document.getElementById("year").textContent = new Date().getFullYear();
  document.getElementById("heroSearch").addEventListener("submit", event => {
    event.preventDefault();
    document.getElementById("filterQuery").value = document.getElementById("heroQuery").value;
    document.getElementById("filterLocation").value = document.getElementById("heroLocation").value;
    location.hash = "#browse";
    navigate("browse");
    loadEquipment("browseGrid", searchFilters("filterForm"));
  });
  document.getElementById("filterForm").addEventListener("submit", event => {
    event.preventDefault();
    loadEquipment("browseGrid", searchFilters("filterForm"));
  });
  document.getElementById("clearFilters").addEventListener("click", () => {
    document.getElementById("filterForm").reset();
    showSavedOnly = false;
    document.getElementById("showSaved").setAttribute("aria-pressed", "false");
    document.getElementById("showSaved").textContent = "Show saved";
    loadEquipment("browseGrid");
  });
  document.getElementById("showSaved").addEventListener("click", event => {
    showSavedOnly = !showSavedOnly;
    event.currentTarget.setAttribute("aria-pressed", String(showSavedOnly));
    event.currentTarget.textContent = showSavedOnly ? "Show all" : "Show saved";
    loadEquipment("browseGrid", searchFilters("filterForm"));
  });
  document.getElementById("loginForm").addEventListener("submit", handleLogin);
  document.getElementById("registerForm").addEventListener("submit", handleRegister);
  document.getElementById("equipmentForm").addEventListener("submit", createEquipment);
  document.querySelector('#equipmentForm input[name="image"]').addEventListener("change", event => previewEquipmentPhoto(event.currentTarget));
  document.getElementById("contactForm").addEventListener("submit", submitContact);
  document.getElementById("bookingForm").addEventListener("submit", submitBooking);
  document.getElementById("bookingForm").addEventListener("change", refreshBookingEstimate);
  document.getElementById("equipmentEditForm").addEventListener("submit", saveEquipmentChanges);
  document.getElementById("reviewForm").addEventListener("submit", submitReview);
  document.getElementById("logoutButton").addEventListener("click", () => {
    localStorage.removeItem(tokenKey);
    currentUser = null;
    dashboardData = null;
    updateNav();
    showToast("You have signed out.");
    location.hash = "#home";
    navigate("home");
  });
  document.addEventListener("click", event => {
    const pageLink = event.target.closest("[data-page-link]");
    if (pageLink) {
      event.preventDefault();
      const page = pageLink.dataset.pageLink;
      if (page === "list" && !currentUser) {
        showToast("Sign in to list your equipment.");
        location.hash = "#auth";
        setAuthMode("login");
        navigate("auth");
        return;
      }
      if (page === "dashboard" && !currentUser) {
        location.hash = "#auth";
        navigate("auth");
        return;
      }
      if (pageLink.dataset.authMode) setAuthMode(pageLink.dataset.authMode);
      location.hash = `#${page}${pageLink.dataset.authMode === "register" ? "?register" : ""}`;
      navigate(page);
      return;
    }
    const card = event.target.closest("[data-category-id]");
    if (card) {
      document.getElementById("filterCategory").value = card.dataset.categoryId;
      location.hash = "#browse";
      navigate("browse");
      loadEquipment("browseGrid", searchFilters("filterForm"));
      return;
    }
    const book = event.target.closest("[data-book-equipment]");
    if (book) { bookEquipment(Number(book.dataset.bookEquipment)); return; }
    const uploadImage = event.target.closest("[data-upload-image]");
    if (uploadImage) {
      document.querySelector(`[data-equipment-image-input="${uploadImage.dataset.uploadImage}"]`)?.click();
      return;
    }
    const save = event.target.closest("[data-save-equipment]");
    if (save) {
      const id = Number(save.dataset.saveEquipment);
      if (savedEquipmentIds.has(id)) savedEquipmentIds.delete(id);
      else savedEquipmentIds.add(id);
      localStorage.setItem(savedEquipmentKey, JSON.stringify([...savedEquipmentIds]));
      if (save.closest("#browseGrid")) loadEquipment("browseGrid", searchFilters("filterForm"));
      else {
        const isSaved = savedEquipmentIds.has(id);
        save.classList.toggle("saved", isSaved);
        save.setAttribute("aria-pressed", String(isSaved));
        save.setAttribute("aria-label", `${isSaved ? "Remove from" : "Save to"} favorites`);
        save.innerHTML = `<i class="fa-${isSaved ? "solid" : "regular"} fa-heart" aria-hidden="true"></i>`;
      }
      return;
    }
    const ownerToggle = event.target.closest("[data-owner-details]");
    if (ownerToggle) {
      const panel = ownerToggle.nextElementSibling;
      const open = panel.hidden;
      panel.hidden = !open;
      ownerToggle.setAttribute("aria-expanded", String(open));
      ownerToggle.lastChild.textContent = open ? "Hide owner details" : "Show owner details";
      return;
    }
    const view = event.target.closest("[data-view-equipment]");
    if (view) {
      showEquipmentDetails(Number(view.dataset.viewEquipment));
      return;
    }
    const decision = event.target.closest("[data-decision]");
    if (decision) { decideBooking(Number(decision.dataset.bookingId), decision.dataset.decision); return; }
    const cancel = event.target.closest("[data-cancel-booking]");
    if (cancel) { cancelBooking(Number(cancel.dataset.cancelBooking)); return; }
    const availability = event.target.closest("[data-toggle-availability]");
    if (availability) { toggleAvailability(Number(availability.dataset.toggleAvailability), availability.dataset.nextAvailability === "true"); }
    const edit = event.target.closest("[data-edit-equipment]");
    if (edit) { editEquipment(Number(edit.dataset.editEquipment)); return; }
    const remove = event.target.closest("[data-delete-equipment]");
    if (remove) { deleteEquipment(Number(remove.dataset.deleteEquipment)); }
    const review = event.target.closest("[data-review-booking]");
    if (review) { startReview(Number(review.dataset.reviewBooking)); }
  });
  document.addEventListener("change", event => {
    const input = event.target.closest("[data-equipment-image-input]");
    if (input) uploadEquipmentPhoto(Number(input.dataset.equipmentImageInput), input);
  });
  document.addEventListener("click", event => {
    const tab = event.target.closest("[data-auth-tab]");
    if (tab) setAuthMode(tab.dataset.authTab);
    const dashboard = event.target.closest("[data-dashboard-tab]");
    if (dashboard) dashboardTab(dashboard.dataset.dashboardTab);
  });
  window.addEventListener("hashchange", () => {
    const page = location.hash.slice(1).split("?")[0] || "home";
    navigate(document.querySelector(`[data-page="${page}"]`) ? page : "not-found");
  });
  updateNav();
  setupPasswordToggles();
  await loadCategories();
  await loadTestimonials();
  await loadEquipment("featuredGrid", {limit:3});
  await loadEquipment("recentGrid", {limit:6});
  const token = localStorage.getItem(tokenKey);
  if (token) {
    try { currentUser = await api("/auth/me"); updateNav(); }
    catch { localStorage.removeItem(tokenKey); }
  }
  const page = location.hash.slice(1).split("?")[0] || "home";
  navigate(document.querySelector(`[data-page="${page}"]`) ? page : "not-found");
}

document.addEventListener("DOMContentLoaded", startApp);
