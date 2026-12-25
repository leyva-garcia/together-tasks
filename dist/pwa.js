const button = document.getElementById("install");
const dialog = document.getElementById("install-dialog");
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
// iPadOS identifies itself as a Mac, so also check for touch.
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let installPrompt;

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
    .catch(error => console.warn("Offline support unavailable", error));
}

// Android and desktop Chromium offer a native install prompt.
addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  button.hidden = false;
});
addEventListener("appinstalled", () => {
  installPrompt = null;
  button.hidden = true;
});

// iPhone and iPad have no prompt, so show the steps instead.
if (ios && !installed) button.hidden = false;

button.onclick = async () => {
  if (!installPrompt) return dialog.showModal();
  const prompt = installPrompt;
  installPrompt = null;
  button.hidden = true;
  await prompt.prompt();
};
