let installPrompt = null;

const installButton = document.getElementById("install-app-button");
const installStatus = document.getElementById("install-app-status");
const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function showInstallStatus(message) {
  if (!installStatus) return;
  installStatus.textContent = message;
  installStatus.hidden = false;
}

if (installButton) {
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  installButton.hidden = isInstalled();

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    if (!isInstalled()) installButton.hidden = false;
  });

  installButton.addEventListener("click", async () => {
    if (!installPrompt) {
      showInstallStatus(isIOS
        ? "Tap your browser's Share button, then choose Add to Home Screen."
        : "Chrome: open the menu > Cast, save, and share > Install page as app. Edge: open the menu > Apps > Install this site as an app.");
      return;
    }

    const prompt = installPrompt;
    installPrompt = null;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") installButton.hidden = true;
    } catch (error) {
      console.error("Unable to open the app installation prompt:", error);
      showInstallStatus("Unable to open the installation prompt. Please use your browser menu.");
    }
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    installButton.hidden = true;
    showInstallStatus("Youth Diary has been installed on this device.");
  });
}

if ("serviceWorker" in navigator) {
  const serviceWorkerContainer = navigator.serviceWorker;
  const shouldReloadAfterUpdate = Boolean(serviceWorkerContainer.controller);

  if (shouldReloadAfterUpdate) {
    let isReloading = false;
    serviceWorkerContainer.addEventListener("controllerchange", () => {
      if (isReloading) return;
      isReloading = true;
      window.location.reload();
    });
  }

  const activateAfterInstall = worker => {
    if (!worker) return;

    const requestActivation = () => {
      if (worker.state === "installed") {
        worker.postMessage({ type: "ACTIVATE_UPDATE" });
      }
    };

    requestActivation();
    worker.addEventListener("statechange", requestActivation);
  };

  window.addEventListener("load", () => {
    serviceWorkerContainer.register("./sw.js")
      .then(registration => {
        activateAfterInstall(registration.waiting);
        activateAfterInstall(registration.installing);
        registration.addEventListener("updatefound", () => {
          activateAfterInstall(registration.installing);
        });
        return registration.update();
      })
      .catch(error => {
        console.error("Unable to register or update the Youth app service worker:", error);
      });
  });
}
