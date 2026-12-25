import { setText } from "./language.js";

export function setupVoice($) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = $("mic"), language = $("language"), task = $("task");
  const status = message => setText($("speech-status"), message);
  let active;
  // Speech recognition is unreliable in iPhone and iPad Home Screen apps.
  const homeScreen = navigator.standalone === true;
  const keyboardHint = "To dictate, tap the task field, then the microphone on your keyboard.";
  if (!Recognition || !window.isSecureContext) {
    status(homeScreen ? keyboardHint : "Dictation unavailable here. Try a supported browser on HTTPS or localhost.");
    return () => {};
  }
  $("voice").hidden = false;
  function finish(message = "") {
    active = null;
    mic.setAttribute("aria-pressed", "false");
    setText($("mic-label"), "Dictate");
    language.disabled = false;
    status(message);
  }
  function cancel() {
    const previous = active;
    finish();
    previous?.abort();
  }
  mic.onclick = () => {
    if (active) return cancel();
    try {
      const recognition = active = new Recognition();
      recognition.lang = language.value;
      recognition.onresult = event => {
        if (active !== recognition) return;
        const words = event.results[0][0].transcript.trim();
        const draft = [task.value.trimEnd(), words].filter(Boolean).join(" ");
        if (draft.length > task.maxLength) return finish("Too long. Try a shorter phrase.");
        task.value = draft;
        finish("Review your task, then press Add or Enter.");
      };
      recognition.onerror = event => {
        if (active !== recognition) return;
        finish(homeScreen ? keyboardHint : ["not-allowed","service-not-allowed","audio-capture"].includes(event.error)
          ? "Check microphone access or type your task."
          : "Couldn’t hear you. Try again or type your task.");
      };
      recognition.onend = () => {
        if (active === recognition) finish(homeScreen ? keyboardHint : "No speech detected. Try again.");
      };
      mic.setAttribute("aria-pressed", "true");
      setText($("mic-label"), "Cancel");
      language.disabled = true;
      status("Listening…");
      recognition.start();
    } catch { finish(homeScreen ? keyboardHint : "Dictation couldn’t start. Please type your task."); }
  };
  task.addEventListener("input", cancel);
  window.addEventListener("pagehide", cancel);
  return cancel;
}
