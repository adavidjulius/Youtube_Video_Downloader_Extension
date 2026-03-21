// popup.js — v4
const send = msg => new Promise(r => chrome.runtime.sendMessage(msg, r));

const dot      = document.getElementById("dot");
const slabel   = document.getElementById("slabel");
const scNotYt  = document.getElementById("sc-notyt");
const scNoSrv  = document.getElementById("sc-nosrv");
const scMain   = document.getElementById("sc-main");
const vtitle   = document.getElementById("vtitle");
const vmeta    = document.getElementById("vmeta");
const jobsSec  = document.getElementById("jobs-section");
const plInput  = document.getElementById("pl-input");
const plFetch  = document.getElementById("pl-fetch");
const plInfo   = document.getElementById("pl-info");

let videoUrl      = "";
let pollTimer     = null;
let playlistUrl   = "";   // confirmed playlist from paste box
let playlistReady = false;

// ── Server status ──────────────────────────────────────────────────────────
function setSrv(state, msg) {
  dot.className = "dot " + state;  // ok | err | warn | spin
  slabel.textContent = msg;
}
async function checkSrv() {
  setSrv("spin","Checking server…");
  const r = await send({ action:"ping" });
  if (r && !r.error && r.ok !== false) {
    const net = r.network ? "✅" : "📡";
    setSrv("ok", `Running · yt-dlp ${r.version||""} · ${net} network`);
    return true;
  }
  setSrv("err","Server offline — run server.py");
  return false;
}

// ── Screens ────────────────────────────────────────────────────────────────
function show(id) {
  [scNotYt, scNoSrv, scMain].forEach(e => e.style.display="none");
  document.getElementById(id).style.display = "block";
}

// ── Tabs ───────────────────────────────────────────────────────────────────
document.querySelectorAll(".tab").forEach(t => {
  t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(x => x.classList.remove("on"));
    t.classList.add("on");
    const isVid = t.dataset.tab === "video";
    const qv = document.getElementById("ql-video");
    const qa = document.getElementById("ql-audio");
    qv.style.display = isVid ? "flex" : "none";
    qa.style.display = isVid ? "none"  : "flex";
    qv.style.flexDirection = "column";
    qa.style.flexDirection = "column";
  });
});

// ── Playlist paste box ────────────────────────────────────────────────────
plFetch.addEventListener("click", fetchPlaylistInfo);
plInput.addEventListener("keydown", e => { if (e.key==="Enter") fetchPlaylistInfo(); });

async function fetchPlaylistInfo() {
  const url = plInput.value.trim();
  if (!url) { plInfo.innerHTML = "<span style='color:#e74c3c'>Paste a playlist URL first</span>"; return; }
  if (!url.includes("youtube.com") && !url.includes("youtu.be")) {
    plInfo.innerHTML = "<span style='color:#e74c3c'>Not a YouTube URL</span>"; return;
  }
  plInfo.innerHTML = "<span style='color:#f39c12'>Loading playlist info…</span>";
  plFetch.disabled = true;
  const r = await send({ action:"playlistInfo", url });
  plFetch.disabled = false;
  if (!r || r.error) {
    plInfo.innerHTML = `<span style='color:#e74c3c'>Error: ${r?.error||"Could not reach server"}</span>`;
    return;
  }
  if (!r.count) {
    plInfo.innerHTML = "<span style='color:#e74c3c'>No videos found — is this a playlist URL?</span>";
    return;
  }
  playlistUrl   = url;
  playlistReady = true;
  plInfo.innerHTML = `
    <div style="color:#2ecc71;font-weight:700">${esc(r.title||"Playlist")} — ${r.count} videos</div>
    <div style="color:#888;font-size:10px;margin-top:3px">Click a quality below to download entire playlist</div>`;
}

// ── Quality buttons ────────────────────────────────────────────────────────
document.querySelectorAll(".qb").forEach(b => {
  b.addEventListener("click", async () => {
    // If playlist is ready in paste box, download that; else download current page video
    const url        = playlistReady ? playlistUrl : videoUrl;
    const is_playlist = playlistReady || videoUrl.includes("list=");
    const title       = playlistReady
      ? (plInfo.querySelector("[style*='2ecc71']")?.textContent?.trim() || "Playlist")
      : (vtitle.textContent || "");

    if (!url) { alert("No URL to download"); return; }

    const r = await send({
      action: "download",
      url, quality: b.dataset.q,
      audio_only: b.dataset.a === "true",
      is_playlist, title
    });
    if (r && r.error) { alert("Error: " + r.error); return; }

    // Reset playlist box after queueing
    if (playlistReady) {
      plInput.value  = "";
      plInfo.innerHTML = "<span style='color:#2ecc71;font-size:11px'>✅ Playlist queued!</span>";
      playlistUrl    = "";
      playlistReady  = false;
    }
    renderJobs();
  });
});

// ── Jobs list ──────────────────────────────────────────────────────────────
const STATUS = {
  queued:"⏳ Queued", downloading:"⬇ Downloading",
  merging:"🔀 Merging A+V", converting:"🎵 Converting",
  done:"✅ Done", error:"❌ Error",
  cancelled:"🚫 Cancelled", waiting_network:"📡 Waiting for network…"
};

async function renderJobs() {
  const jobs = await send({ action:"jobs" });
  if (!Array.isArray(jobs)||!jobs.length) { jobsSec.innerHTML=""; return; }

  jobsSec.innerHTML = `<div class="jhead">DOWNLOADS (${jobs.length})</div>` +
    jobs.map(j => {
      const bar   = j.status==="done"?"#2ecc71":j.status==="error"?"#e74c3c":j.status==="waiting_network"?"#f39c12":"#ff2020";
      const pct   = j.progress||0;
      const lbl   = STATUS[j.status]||j.status;
      const speed = j.speed ? ` · ${j.speed}`:"";
      const eta   = j.eta   ? ` · ETA ${j.eta}`:"";
      const active = ["downloading","queued","merging","converting","waiting_network"].includes(j.status);
      const plBadge = j.is_playlist && j.playlist_total
        ? `<div class="jpl">📋 ${j.playlist_index}/${j.playlist_total}</div>` : "";
      const fname = j.filename
        ? `<div class="jfname">${esc(j.filename)}</div>` : "";
      const err = j.error && j.status!=="waiting_network"
        ? `<div class="jerr">${esc(j.error)}</div>` : "";
      const netWarn = j.status==="waiting_network"
        ? `<div class="jnet">📡 ${esc(j.error||"Reconnecting…")}</div>` : "";
      const cancelBtn = active
        ? `<button class="jx" data-id="${j.job_id}">✕</button>` : "";
      return `<div class="jcard">
        <div class="jrow"><span class="jlbl">${lbl}${speed}${eta}</span>${cancelBtn}</div>
        <div class="jbar"><div class="jfill" style="width:${pct}%;background:${bar}"></div></div>
        ${plBadge}${fname}${err}${netWarn}
      </div>`;
    }).join("");

  jobsSec.querySelectorAll(".jx").forEach(b => {
    b.onclick = async () => { await send({ action:"cancel", job_id:b.dataset.id }); renderJobs(); };
  });
}

// ── Footer ─────────────────────────────────────────────────────────────────
document.getElementById("btn-folder").onclick = () => send({ action:"openFolder" });
document.getElementById("btn-clr").onclick    = async () => { await send({ action:"clearDone" }); renderJobs(); };
document.getElementById("srefresh").onclick   = init;

// ── Init ───────────────────────────────────────────────────────────────────
async function init() {
  if (pollTimer) clearInterval(pollTimer);

  const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
  const url   = tab?.url || "";
  const isYT  = /youtube\.com\/(watch|shorts|playlist)/.test(url) || /youtu\.be\//.test(url);

  if (!isYT) { show("sc-notyt"); setSrv("err","Navigate to YouTube first"); return; }

  videoUrl = url;
  vtitle.textContent = (tab.title||"").replace(" - YouTube","").trim() || "YouTube Video";
  const m = url.match(/[?&]v=([^&]+)/);
  vmeta.textContent = m ? `ID: ${m[1]}` : (url.includes("list=") ? "Playlist" : "");

  const ok = await checkSrv();
  if (!ok) { show("sc-nosrv"); return; }

  show("sc-main");
  renderJobs();
  pollTimer = setInterval(renderJobs, 1000);
}

function esc(s){ return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

init();
