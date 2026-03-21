// background.js — relay to local server
const BASE = "http://127.0.0.1:9876";

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const go = (url, opts) =>
    fetch(url, opts)
      .then(r => r.json())
      .then(d => sendResponse(d))
      .catch(e => sendResponse({ error: e.message }));

  switch (msg.action) {
    case "ping":           go(`${BASE}/ping`); return true;
    case "jobs":           go(`${BASE}/jobs`); return true;
    case "cancel":         go(`${BASE}/cancel?job=${encodeURIComponent(msg.job_id)}`); return true;
    case "clearDone":      go(`${BASE}/clear-done`); return true;
    case "openFolder":     go(`${BASE}/open-folder`); return true;
    case "playlistInfo":   go(`${BASE}/playlist-info?url=${encodeURIComponent(msg.url)}`); return true;
    case "download":
      go(`${BASE}/download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url:         msg.url,
          quality:     msg.quality,
          audio_only:  msg.audio_only  || false,
          is_playlist: msg.is_playlist || false,
          title:       msg.title       || "",
        })
      });
      return true;
  }
});
