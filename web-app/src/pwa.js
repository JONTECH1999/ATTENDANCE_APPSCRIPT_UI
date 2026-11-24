let installPrompt = null;

const installButton = document.getElementById('install-app-button');
const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

if (installButton) {
  const markInstalled = () => {
    installButton.dataset.installed = 'true';
    installButton.hidden = true;
  };
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const showInstallInstructions = () => {
    const message = isIOS
      ? 'Tap Share in your browser, then choose Add to Home Screen.'
      : 'Open your browser menu and choose Install app or Add to Home screen.';
    window.showToast(message, 'info');
  };

  if (isInstalled()) markInstalled();
  else installButton.hidden = Boolean(document.getElementById('statistics-page')?.hidden);

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    if (!isInstalled() && !document.getElementById('statistics-page')?.hidden) {
      installButton.hidden = false;
    }
  });

  installButton.addEventListener('click', async () => {
    if (!installPrompt) {
      showInstallInstructions();
      return;
    }
    const prompt = installPrompt;
    installPrompt = null;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') markInstalled();
    } catch (error) {
      console.error('Unable to open the app installation prompt:', error);
      window.showToast('Unable to open the installation prompt. Please use your browser menu.', 'error');
    }
  });

  window.addEventListener('appinstalled', markInstalled);
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(error => {
      console.error('Unable to register the app service worker:', error);
    });
  });
}
