const mobileNav = document.querySelector(".mobile-nav");
const navPill = document.querySelector(".nav-pill");
const sideNav = document.querySelector(".side-nav");
const sideNavPill = sideNav ? document.createElement("span") : null;

if (sideNav && sideNavPill) {
  sideNav.classList.add("has-pill");
  sideNavPill.className = "side-nav-pill";
  sideNavPill.setAttribute("aria-hidden", "true");
  sideNav.prepend(sideNavPill);
}

function getNavPillMetrics(button) {
  if (!mobileNav || !button) return null;
  const navBounds = mobileNav.getBoundingClientRect();
  const buttonBounds = button.getBoundingClientRect();
  const navIcon = button.querySelector("svg, img");
  const navLabel = button.querySelector(".nav-label");
  const iconWidth = navIcon ? navIcon.getBoundingClientRect().width : 22;
  const labelWidth = navLabel ? navLabel.scrollWidth : 0;
  const pillWidth = Math.min(buttonBounds.width - 4, Math.max(58, iconWidth + (labelWidth ? labelWidth + 6 : 0) + 14));
  return {
    left: buttonBounds.left - navBounds.left + (buttonBounds.width - pillWidth) / 2,
    width: pillWidth
  };
}

function updateNavPill() {
  if (!mobileNav || !navPill) return;
  if (window.getComputedStyle(mobileNav).display === "none") {
    navPill.style.opacity = "0";
    return;
  }
  const activeButton = mobileNav.querySelector("[data-tab].active");
  const metrics = getNavPillMetrics(activeButton);
  if (!metrics) {
    navPill.style.opacity = "0";
    return;
  }
  navPill.style.setProperty("--pill-x", `${metrics.left}px`);
  navPill.style.width = `${metrics.width}px`;
  navPill.style.opacity = "1";
}

function placeNavPill(button) {
  const metrics = getNavPillMetrics(button);
  if (!metrics) return;
  navPill.style.transition = "none";
  navPill.style.setProperty("--pill-x", `${metrics.left}px`);
  navPill.style.width = `${metrics.width}px`;
  navPill.style.opacity = "1";
  navPill.getBoundingClientRect();
  navPill.style.removeProperty("transition");
}

function getSideNavPillMetrics(button) {
  if (!sideNav || !button) return null;
  const navBounds = sideNav.getBoundingClientRect();
  const buttonBounds = button.getBoundingClientRect();
  return {
    top: buttonBounds.top - navBounds.top,
    height: buttonBounds.height
  };
}

function updateSideNavPill() {
  if (!sideNav || !sideNavPill) return;
  if (window.getComputedStyle(sideNav).display === "none") {
    sideNavPill.style.opacity = "0";
    return;
  }
  const activeButton = sideNav.querySelector("[data-tab].active");
  const metrics = getSideNavPillMetrics(activeButton);
  if (!metrics) {
    sideNavPill.style.opacity = "0";
    return;
  }
  sideNavPill.style.setProperty("--pill-y", `${metrics.top}px`);
  sideNavPill.style.height = `${metrics.height}px`;
  sideNavPill.style.opacity = "1";
}

function placeSideNavPill(button) {
  const metrics = getSideNavPillMetrics(button);
  if (!metrics || !sideNavPill) return;
  sideNavPill.style.transition = "none";
  sideNavPill.style.setProperty("--pill-y", `${metrics.top}px`);
  sideNavPill.style.height = `${metrics.height}px`;
  sideNavPill.style.opacity = "1";
  sideNavPill.getBoundingClientRect();
  sideNavPill.style.removeProperty("transition");
}

function findRouteTransitionSourceTab() {
  const transitionKey = "youth-mobile-nav-transition";
  try {
    const storedTransition = sessionStorage.getItem(transitionKey);
    if (!storedTransition) return null;
    sessionStorage.removeItem(transitionKey);
    const [sourceTab, destinationPath] = storedTransition.split("|");
    if (destinationPath !== window.location.pathname) return null;
    return sourceTab;
  } catch (error) {
    console.warn("Unable to restore the previous mobile navigation tab:", error);
    return null;
  }
}

const routeTransitionSourceTab = findRouteTransitionSourceTab();
const isAttendancePage = /(?:^|\/)attendance\.html$/i.test(window.location.pathname);

if (!isAttendancePage && !routeTransitionSourceTab) {
  window.location.replace(new URL("./attendance.html", window.location.href).href);
}

if (mobileNav && navPill) {
  window.addEventListener("resize", updateNavPill);
  const routeOrigin = [...mobileNav.querySelectorAll("[data-tab]")]
    .find(button => button.dataset.tab === routeTransitionSourceTab) || null;
  const activeButton = mobileNav.querySelector("[data-tab].active");
  if (routeOrigin && activeButton && routeOrigin !== activeButton) {
    placeNavPill(routeOrigin);
    window.requestAnimationFrame(updateNavPill);
  } else {
    updateNavPill();
    window.requestAnimationFrame(updateNavPill);
  }
}

if (sideNav && sideNavPill) {
  window.addEventListener("resize", updateSideNavPill);
  const routeOrigin = [...sideNav.querySelectorAll("[data-tab]")]
    .find(button => button.dataset.tab === routeTransitionSourceTab) || null;
  const activeButton = sideNav.querySelector("[data-tab].active");
  if (routeOrigin && activeButton && routeOrigin !== activeButton) {
    placeSideNavPill(routeOrigin);
    window.requestAnimationFrame(updateSideNavPill);
  } else {
    placeSideNavPill(activeButton);
  }
}

document.querySelectorAll("[data-tab]").forEach((button) => {
  button.addEventListener("click", (event) => {
    const previousMobileTab = mobileNav?.querySelector("[data-tab].active");
    if (button.closest(".side-nav, .mobile-nav") && button instanceof HTMLAnchorElement &&
      event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      const destination = new URL(button.href, window.location.href);
      if (destination.origin === window.location.origin && destination.pathname !== window.location.pathname &&
        previousMobileTab?.dataset.tab && button.dataset.tab) {
        try {
          sessionStorage.setItem("youth-mobile-nav-transition", `${previousMobileTab.dataset.tab}|${destination.pathname}`);
        } catch (error) {
          console.warn("Unable to save the previous mobile navigation tab:", error);
        }
      }
    }
    const tab = button.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach((item) => item.classList.toggle("active", item.dataset.tab === tab));
    updateNavPill();
    updateSideNavPill();
  });
});

let isNavigatingAway = false;
document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;

  const destination = new URL(anchor.href, window.location.href);
  const current = new URL(window.location.href);
  if (!["http:", "https:", "file:"].includes(destination.protocol) ||
      destination.origin !== current.origin ||
      (destination.pathname === current.pathname && destination.search === current.search)) return;

  event.preventDefault();
  if (isNavigatingAway) return;
  isNavigatingAway = true;
  try {
    sessionStorage.setItem("youth-skip-loader-once", "true");
  } catch (error) {
    console.warn("Unable to save Youth navigation state:", error);
  }
  window.location.assign(destination.href);
});
