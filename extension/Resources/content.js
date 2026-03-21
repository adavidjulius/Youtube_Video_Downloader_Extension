// content.js — injects Download button on YouTube pages
(function () {
  "use strict";
  const BASE = "http://127.0.0.1:9876";
  let injected = false, lastVid = null, panel = null, pollTimer = null;

  new MutationObserver(() => {
    const v = getVid();
    if (v && v !== lastVid) { lastVid = v; injected = false; setTimeout(tryInject, 1200); }
  }).observe(document.documentElement, { subtree: true, childList: true });
  setTimeout(tryInject, 1500);

  function getVid()  { const m = location.href.match(/[?&]v=([^&]+)/); return m ? m[1] : null; }
  function isWatch() { return location.pathname.includes("/watch"); }
  function isPl()    { return location.pathname.includes("/playlist") || location.href.includes("list="); }

  function tryInject() {
    if (injected) return;
    if (!isWatch() && !isPl()) return;
    const row = document.querySelector("#top-level-buttons-computed, ytd-menu-renderer.ytd-watch-metadata, #header-container");
    if (!row) { setTimeout(tryInject, 900); return; }
    if (document.getElementById("ytdl-btn")) return;

    const btn = document.createElement("button");
    btn.id = "ytdl-btn";
    btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>&nbsp;Download`;
    Object.assign(btn.style, {
      display:"inline-flex",alignItems:"center",gap:"5px",padding:"8px 18px",
      background:"#ff2020",color:"#fff",border:"none",borderRadius:"20px",
      fontSize:"14px",fontWeight:"700",fontFamily:'"YouTube Sans","Roboto",sans-serif',
      cursor:"pointer",marginLeft:"8px",boxShadow:"0 2px 10px rgba(255,32,32,.4)",
      transition:"background .2s,transform .1s"
    });
    btn.onmouseenter = () => btn.style.background = "#cc0000";
    btn.onmouseleave = () => btn.style.background = "#ff2020";
    btn.onmousedown  = () => btn.style.transform   = "scale(.95)";
    btn.onmouseup    = () => btn.style.transform   = "scale(1)";
    btn.onclick = togglePanel;
    row.appendChild(btn);
    injected = true;
  }

  function togglePanel() {
    if (panel) { panel.remove(); panel=null; clearInterval(pollTimer); return; }
    buildPanel();
  }

  function buildPanel() {
    const isPlaylist = isPl();
    const title = document.title.replace(" - YouTube","").trim();
    panel = document.createElement("div");
    panel.style.cssText = "position:fixed;bottom:22px;right:22px;z-index:2147483647;";
    panel.innerHTML = `
    <div id="ytdl-inner" style="background:#111;border:1px solid #282828;border-radius:14px;padding:16px;width:300px;box-shadow:0 16px 48px rgba(0,0,0,.8);font-family:'YouTube Sans','Roboto',sans-serif;color:#f0f0f0;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <span style="font-size:14px;font-weight:800;color:#ff2020">⬇ YT Downloader</span>
        <button id="ytdl-x" style="background:none;border:none;color:#555;font-size:16px;cursor:pointer">✕</button>
      </div>
      <div style="font-size:11px;color:#777;margin-bottom:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(title)}</div>

      ${isPlaylist ? `
        <div style="background:#1a1a1a;border:1px solid #ff2020;border-radius:8px;padding:10px 12px;margin-bottom:12px">
          <div style="font-size:11px;color:#ff6060;font-weight:700;margin-bottom:6px">📋 PLAYLIST DETECTED</div>
          <div id="ytdl-pl-info" style="font-size:11px;color:#888">Loading playlist info…</div>
        </div>
      ` : ""}

      <div style="font-size:10px;color:#444;letter-spacing:.08em;font-weight:700;margin-bottom:6px">VIDEO + AUDIO</div>
      ${qb("⚡ Best Quality","best",false,"AUTO")}
      ${qb("🎬 4K","2160",false,"2160p")}
      ${qb("🖥 QHD","1440",false,"1440p")}
      ${qb("📺 Full HD","1080",false,"1080p")}
      ${qb("📱 HD","720",false,"720p")}
      ${qb("💾 SD","480",false,"480p")}
      <div style="font-size:10px;color:#444;letter-spacing:.08em;font-weight:700;margin:10px 0 6px">AUDIO ONLY</div>
      ${qb("🎵 Best MP3","best",true,"MP3")}

      <div id="ytdl-jobs"></div>
      <button id="ytdl-folder" style="display:block;width:100%;margin-top:11px;padding:8px;background:#1c1c1c;border:1px solid #2a2a2a;border-radius:8px;color:#666;font-size:11px;cursor:pointer;font-family:inherit">📁 Open Downloads Folder</button>
    </div>`;
    document.body.appendChild(panel);

    panel.querySelector("#ytdl-x").onclick = togglePanel;
    panel.querySelector("#ytdl-folder").onclick = () => fetch(`${BASE}/open-folder`).catch(()=>{});

    panel.querySelectorAll(".ytdl-qb").forEach(b => {
      Object.assign(b.style, {
        display:"flex",alignItems:"center",justifyContent:"space-between",
        width:"100%",padding:"8px 11px",marginBottom:"5px",
        background:"#1c1c1c",border:"1px solid #2a2a2a",borderRadius:"8px",
        color:"#e0e0e0",fontSize:"12px",fontWeight:"700",cursor:"pointer",
        fontFamily:"inherit",transition:"all .15s"
      });
      b.onmouseenter = () => Object.assign(b.style,{background:"#ff2020",borderColor:"#ff2020",transform:"translateX(3px)"});
      b.onmouseleave = () => Object.assign(b.style,{background:"#1c1c1c",borderColor:"#2a2a2a",transform:"translateX(0)"});
      b.onclick = () => startDL(b.dataset.q, b.dataset.a === "true", isPlaylist);
    });

    if (isPlaylist) loadPlInfo();
    pollTimer = setInterval(renderJobs, 900);
    renderJobs();
  }

  async function loadPlInfo() {
    const el = panel && panel.querySelector("#ytdl-pl-info");
    if (!el) return;
    try {
      const r = await fetch(`${BASE}/playlist-info?url=${encodeURIComponent(location.href)}`);
      const d = await r.json();
      if (d.error) { el.textContent = "Could not load playlist info"; return; }
      el.innerHTML = `<strong style="color:#ccc">${esc(d.title||"Playlist")}</strong> — ${d.count} videos`;
    } catch(e) { el.textContent = "Server not running"; }
  }

  function qb(label, q, audio, badge) {
    return `<button class="ytdl-qb" data-q="${q}" data-a="${audio}">
      <span>${label}</span>
      <span style="font-size:10px;background:#222;padding:2px 7px;border-radius:4px;color:#666;font-family:monospace">${badge}</span>
    </button>`;
  }

  async function startDL(quality, audioOnly, isPlaylist) {
    try {
      await fetch(`${BASE}/download`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({
          url: location.href, quality, audio_only: audioOnly,
          is_playlist: isPlaylist,
          title: document.title.replace(" - YouTube","").trim()
        })
      });
      renderJobs();
    } catch(e) { alert("❌ Server not running — start server.py first"); }
  }

  async function renderJobs() {
    if (!panel) return;
    const el = panel.querySelector("#ytdl-jobs");
    if (!el) return;
    try {
      const jobs = await fetch(`${BASE}/jobs`).then(r => r.json());
      if (!Array.isArray(jobs)||!jobs.length) { el.innerHTML=""; return; }
      el.innerHTML = `<div style="font-size:10px;color:#444;letter-spacing:.08em;font-weight:700;margin:12px 0 6px">ACTIVE DOWNLOADS</div>` +
        jobs.map(j => jobCard(j)).join("");
      el.querySelectorAll(".ytdl-cancel").forEach(b=>{
        b.onclick = () => fetch(`${BASE}/cancel?job=${b.dataset.id}`).then(()=>renderJobs());
      });
    } catch(_){}
  }

  function jobCard(j) {
    const bar = j.status==="done"?"#2ecc71":j.status==="error"?"#e74c3c":j.status==="waiting_network"?"#f39c12":"#ff2020";
    const pct = j.progress||0;
    const STATUS = {
      queued:"⏳ Queued",downloading:"⬇ Downloading",merging:"🔀 Merging A+V",
      converting:"🎵 Converting",done:"✅ Done",error:"❌ Error",
      cancelled:"🚫 Cancelled",waiting_network:"📡 Waiting for network…"
    };
    const lbl = STATUS[j.status]||j.status;
    const speed = j.speed?` · ${j.speed}`:"";
    const eta   = j.eta  ?` · ETA ${j.eta}`:"";
    const plInfo = j.is_playlist && j.playlist_total
      ? `<div style="font-size:10px;color:#888;margin-top:2px">📋 ${j.playlist_index}/${j.playlist_total}</div>` : "";
    const fname = j.filename
      ? `<div style="font-size:10px;color:#555;font-family:monospace;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.filename)}</div>` : "";
    const err = j.error && j.status!=="waiting_network"
      ? `<div style="font-size:10px;color:#e74c3c;margin-top:3px">${esc(j.error)}</div>` : "";
    const netWarn = j.status==="waiting_network"
      ? `<div style="font-size:10px;color:#f39c12;margin-top:3px">📡 ${esc(j.error||"Reconnecting…")}</div>` : "";
    const active = ["downloading","queued","merging","converting","waiting_network"].includes(j.status);
    const cancelBtn = active
      ? `<button class="ytdl-cancel" data-id="${j.job_id}" style="background:none;border:none;color:#555;font-size:11px;cursor:pointer">✕</button>` : "";
    return `<div style="background:#191919;border:1px solid #252525;border-radius:8px;padding:9px 11px;margin-bottom:5px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
        <span style="font-size:11px;font-weight:700;color:#ccc">${lbl}${speed}${eta}</span>${cancelBtn}
      </div>
      <div style="height:3px;background:#222;border-radius:2px;overflow:hidden;margin-bottom:4px">
        <div style="height:100%;width:${pct}%;background:${bar};border-radius:2px;transition:width .4s"></div>
      </div>
      ${plInfo}${fname}${err}${netWarn}
    </div>`;
  }

  function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
})();
