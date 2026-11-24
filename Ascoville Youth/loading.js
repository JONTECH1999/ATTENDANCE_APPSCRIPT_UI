(() => {
  const screen = document.querySelector("[data-youth-loader]");
  if (!screen) return;

  try {
    if (sessionStorage.getItem("youth-skip-loader-once") === "true") {
      sessionStorage.removeItem("youth-skip-loader-once");
      screen.remove();
      return;
    }
  } catch (error) {
    console.warn("Unable to read Youth navigation state:", error);
  }

  const startedAt = performance.now();
  const minimumVisibleTime = 820;

  function dismiss() {
    const remaining = Math.max(0, minimumVisibleTime - (performance.now() - startedAt));
    window.setTimeout(() => {
      screen.setAttribute("aria-hidden", "true");
      screen.classList.add("is-leaving");

      const removeScreen = () => screen.remove();
      screen.addEventListener("transitionend", event => {
        if (event.target === screen && event.propertyName === "opacity") removeScreen();
      });
      window.setTimeout(removeScreen, 400);
    }, remaining);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", dismiss, { once: true });
  } else {
    dismiss();
  }
})();
