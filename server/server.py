#!/usr/bin/env python3
"""
YTDownloader v4 Server
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Features:
  • Parallel downloads       — 3 simultaneous (configurable)
  • Speed boost              — 8 concurrent fragments per file
  • Network resilience       — waits for reconnect, resumes from exact byte
  • Playlist download        — paste any YouTube playlist URL
  • Cancel / pause support
  • Audio+Video always merged via ffmpeg fallback chain

Requirements:
    brew install yt-dlp ffmpeg

Run:
    python3 server.py
"""

import json, os, signal, socket, subprocess, sys, threading, time
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, HTTPServer
from socketserver import ThreadingMixIn
from urllib.parse import urlparse, parse_qs

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# CONFIG
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
PORT            = 9876
DOWNLOADS_DIR   = os.path.expanduser("~/Downloads/YTDownloader")
MAX_PARALLEL    = 3          # simultaneous downloads
FRAGMENTS       = 8          # concurrent fragment threads per download
NETWORK_RETRY_INTERVAL = 10  # seconds between network checks when offline
MAX_NETWORK_WAIT       = 3600  # give up after 1 hour of no network

os.makedirs(DOWNLOADS_DIR, exist_ok=True)

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# THREAD-SAFE JOB STORE
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
_lock  = threading.Lock()
jobs   = OrderedDict()    # job_id → dict
_procs = {}               # job_id → Popen
_sem   = threading.Semaphore(MAX_PARALLEL)


def new_job(job_id, url, quality, audio_only, is_playlist=False, title=""):
    return {
        "job_id":      job_id,
        "url":         url,
        "title":       title or url,
        "quality":     quality,
        "audio_only":  audio_only,
        "is_playlist": is_playlist,
        "status":      "queued",   # queued|downloading|merging|converting|waiting_network|done|error|cancelled
        "progress":    0,
        "speed":       "",
        "eta":         "",
        "filename":    None,
        "error":       None,
        "network_retries": 0,
        # playlist extras
        "playlist_index":  0,
        "playlist_total":  0,
        "playlist_title":  "",
        "started_at":  None,
        "done_at":     None,
    }


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# NETWORK HELPERS
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
def is_online():
    """Fast check — try to open a TCP socket to 8.8.8.8:53"""
    try:
        socket.setdefaulttimeout(3)
        socket.socket(socket.AF_INET, socket.SOCK_STREAM).connect(("8.8.8.8", 53))
        return True
    except OSError:
        return False


def wait_for_network(job_id, max_wait=MAX_NETWORK_WAIT):
    """
    Block until network is back. Updates job status so the UI shows
    'waiting for network'. Returns True if network came back, False if timed out.
    """
    waited = 0
    while not is_online():
        with _lock:
            if jobs.get(job_id, {}).get("status") == "cancelled":
                return False
            if job_id in jobs:
                jobs[job_id]["status"] = "waiting_network"
                jobs[job_id]["error"]  = f"Network down — retrying every {NETWORK_RETRY_INTERVAL}s (waited {waited}s)"
        if waited >= max_wait:
            return False
        time.sleep(NETWORK_RETRY_INTERVAL)
        waited += NETWORK_RETRY_INTERVAL
    # Network is back
    with _lock:
        if job_id in jobs:
            jobs[job_id]["error"] = None
    return True


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# YT-DLP COMMAND BUILDER
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
def build_cmd(url, quality, audio_only, is_playlist, output_dir):
    if is_playlist:
        out = os.path.join(output_dir, "%(playlist_title)s", "%(playlist_index)s - %(title)s [%(id)s].%(ext)s")
    else:
        out = os.path.join(output_dir, "%(title)s [%(id)s].%(ext)s")

    if audio_only:
        fmt_args = [
            "-f", "bestaudio/best",
            "-x", "--audio-format", "mp3", "--audio-quality", "0",
        ]
    else:
        if quality == "best":
            fmt = (
                "bestvideo[ext=mp4]+bestaudio[ext=m4a]"
                "/bestvideo[ext=mp4]+bestaudio"
                "/bestvideo+bestaudio[ext=m4a]"
                "/bestvideo+bestaudio"
                "/best"
            )
        else:
            fmt = (
                f"bestvideo[height<={quality}][ext=mp4]+bestaudio[ext=m4a]"
                f"/bestvideo[height<={quality}][ext=mp4]+bestaudio"
                f"/bestvideo[height<={quality}]+bestaudio[ext=m4a]"
                f"/bestvideo[height<={quality}]+bestaudio"
                f"/best[height<={quality}]/best"
            )
        fmt_args = [
            "-f", fmt,
            "--merge-output-format", "mp4",
            "--postprocessor-args", "ffmpeg:-c:v copy -c:a aac -b:a 192k",
        ]

    playlist_args = [] if is_playlist else ["--no-playlist"]

    return [
        "yt-dlp",
        *playlist_args,
        "--newline",
        "--progress",
        "--no-part",                        # no .part files — enables resume
        "--continue",                       # resume incomplete downloads
        "--concurrent-fragments", str(FRAGMENTS),
        "--retries",          "infinite",   # retry forever on transient errors
        "--fragment-retries", "infinite",   # same for fragments
        "--retry-sleep",      "5",          # wait 5s between retries
        "--socket-timeout",   "15",         # detect stall faster
        "--http-chunk-size",  "10M",        # larger chunks = fewer requests
        "-o", out,
        *fmt_args,
        url,
    ]


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# DOWNLOAD WORKER  (runs in its own daemon thread)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
def worker(job_id):
    _sem.acquire()
    job = jobs.get(job_id)
    if not job:
        _sem.release()
        return

    job["status"]     = "downloading"
    job["started_at"] = time.time()
    detected_file     = None

    # ── Pre-flight network check ──────────────────────────────────────────
    if not is_online():
        ok = wait_for_network(job_id)
        if not ok:
            job["status"] = "error"
            job["error"]  = "Network unavailable for too long — gave up"
            _sem.release()
            _drain_queue()
            return

    cmd = build_cmd(job["url"], job["quality"], job["audio_only"],
                    job["is_playlist"], DOWNLOADS_DIR)

    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1
        )
        with _lock:
            _procs[job_id] = proc

        job["status"] = "downloading"

        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue

            # ── Network error detection ───────────────────────────────────
            net_errors = (
                "unable to download", "connection reset", "timed out",
                "network is unreachable", "name or service not known",
                "temporary failure in name resolution", "errno 101",
                "errno 110", "errno 111", "errno -2",
            )
            if any(e in line.lower() for e in net_errors):
                job["status"] = "waiting_network"
                job["error"]  = "Network error detected — waiting to reconnect…"
                # yt-dlp has --retries infinite so it will keep trying,
                # but we also do our own check so the UI updates immediately
                ok = wait_for_network(job_id)
                if not ok:
                    proc.terminate()
                    job["status"] = "error"
                    job["error"]  = "Network unavailable for too long"
                    break
                job["status"] = "downloading"
                job["error"]  = None
                continue

            # ── Playlist metadata ─────────────────────────────────────────
            if "[download] Downloading item" in line:
                # "Downloading item 3 of 12"
                parts = line.split()
                try:
                    idx = int(parts[parts.index("item") + 1])
                    tot = int(parts[parts.index("of") + 1])
                    job["playlist_index"] = idx
                    job["playlist_total"] = tot
                except (ValueError, IndexError):
                    pass

            # ── Destination filename ──────────────────────────────────────
            if "[download] Destination:" in line:
                detected_file  = line.split("Destination:")[-1].strip()
                job["filename"] = os.path.basename(detected_file)

            # ── Progress percentage + speed + ETA ────────────────────────
            if "[download]" in line and "%" in line:
                parts = line.split()
                for i, p in enumerate(parts):
                    if p.endswith("%"):
                        try:
                            job["progress"] = round(float(p.rstrip("%")), 1)
                        except ValueError:
                            pass
                    if p in ("MiB/s", "KiB/s", "GiB/s", "B/s") and i > 0:
                        job["speed"] = f"{parts[i-1]} {p}"
                    if p == "ETA" and i + 1 < len(parts):
                        job["eta"] = parts[i + 1]

            # ── Post-processing stages ────────────────────────────────────
            if "[Merger]" in line or "Merging" in line:
                job["status"] = "merging"
            if "[ExtractAudio]" in line:
                job["status"] = "converting"
            if "[ffmpeg]" in line:
                job["status"] = "merging"

        proc.wait()

        if proc.returncode == 0:
            job["status"]   = "done"
            job["progress"] = 100
            job["done_at"]  = time.time()
            job["speed"]    = ""
            job["eta"]      = ""
            job["error"]    = None
            # Reveal in Finder
            if detected_file and os.path.exists(detected_file):
                subprocess.run(["open", "-R", detected_file], check=False)
            elif job["is_playlist"]:
                subprocess.run(["open", DOWNLOADS_DIR], check=False)
            else:
                subprocess.run(["open", DOWNLOADS_DIR], check=False)
        else:
            if job["status"] not in ("cancelled", "error"):
                job["status"] = "error"
                job["error"]  = "yt-dlp exited with an error. Make sure ffmpeg is installed: brew install ffmpeg"

    except FileNotFoundError:
        job["status"] = "error"
        job["error"]  = "yt-dlp not found — run: brew install yt-dlp"
    except Exception as e:
        job["status"] = "error"
        job["error"]  = str(e)
    finally:
        with _lock:
            _procs.pop(job_id, None)
        _sem.release()
        _drain_queue()


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# QUEUE MANAGEMENT
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
_queue = []   # job_ids waiting for a semaphore slot

def enqueue(job_id):
    if _sem._value > 0:
        t = threading.Thread(target=worker, args=(job_id,), daemon=True)
        t.start()
    else:
        with _lock:
            _queue.append(job_id)

def _drain_queue():
    with _lock:
        if not _queue:
            return
        nxt = _queue.pop(0)
    t = threading.Thread(target=worker, args=(nxt,), daemon=True)
    t.start()


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# PLAYLIST INFO HELPER  (runs in background thread)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
def fetch_playlist_info(url):
    """Returns (title, count, entries) — light flat-playlist dump"""
    try:
        r = subprocess.run(
            ["yt-dlp", "--flat-playlist", "--dump-json", url],
            capture_output=True, text=True, timeout=60
        )
        entries = []
        for line in r.stdout.strip().splitlines():
            try:
                e = json.loads(line)
                entries.append({"id": e.get("id"), "title": e.get("title",""), "duration": e.get("duration",0)})
            except Exception:
                pass
        # playlist title from first entry's playlist_title field — or from separate query
        pl_title = ""
        if entries:
            r2 = subprocess.run(
                ["yt-dlp", "--flat-playlist", "--print", "playlist_title", "--playlist-items", "1", url],
                capture_output=True, text=True, timeout=30
            )
            pl_title = r2.stdout.strip().splitlines()[0] if r2.stdout.strip() else "Playlist"
        return {"title": pl_title, "count": len(entries), "entries": entries[:50]}  # cap preview at 50
    except Exception as e:
        return {"error": str(e)}


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# HTTP SERVER
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass  # silence access logs

    def cors(self):
        self.send_header("Access-Control-Allow-Origin",  "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def send_json(self, code, obj):
        body = json.dumps(obj, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type",   "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.cors()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(200)
        self.cors()
        self.end_headers()

    # ── GET routes ────────────────────────────────────────────────────────
    def do_GET(self):
        p  = urlparse(self.path)
        qs = parse_qs(p.query)

        if p.path == "/ping":
            ok, ver = check_ytdlp()
            self.send_json(200, {
                "ok": True, "ytdlp": ok, "version": ver,
                "downloads_dir": DOWNLOADS_DIR,
                "max_parallel": MAX_PARALLEL,
                "network": is_online(),
            })

        elif p.path == "/jobs":
            with _lock:
                self.send_json(200, list(jobs.values()))

        elif p.path == "/status":
            jid = qs.get("job", [None])[0]
            j   = jobs.get(jid)
            self.send_json(200, j) if j else self.send_json(404, {"error": "Not found"})

        elif p.path == "/cancel":
            jid  = qs.get("job", [None])[0]
            proc = _procs.get(jid)
            if proc:
                proc.terminate()
            if jid in jobs:
                jobs[jid]["status"] = "cancelled"
                self.send_json(200, {"cancelled": jid})
            else:
                self.send_json(404, {"error": "Job not found"})

        elif p.path == "/open-folder":
            subprocess.run(["open", DOWNLOADS_DIR], check=False)
            self.send_json(200, {"ok": True})

        elif p.path == "/clear-done":
            with _lock:
                to_del = [k for k, v in jobs.items()
                          if v["status"] in ("done", "cancelled", "error")]
                for k in to_del:
                    jobs.pop(k)
            self.send_json(200, {"cleared": len(to_del)})

        elif p.path == "/playlist-info":
            url = qs.get("url", [None])[0]
            if not url:
                self.send_json(400, {"error": "Missing url"})
                return
            info = fetch_playlist_info(url)
            self.send_json(200, info)

        else:
            self.send_json(404, {"error": "Not found"})

    # ── POST routes ───────────────────────────────────────────────────────
    def do_POST(self):
        p      = urlparse(self.path)
        length = int(self.headers.get("Content-Length", 0))
        body   = self.rfile.read(length)

        if p.path == "/download":
            try:
                data = json.loads(body)
            except Exception:
                self.send_json(400, {"error": "Bad JSON"}); return

            url        = data.get("url", "").strip()
            quality    = data.get("quality", "best")
            audio_only = bool(data.get("audio_only", False))
            is_playlist = bool(data.get("is_playlist", False))
            title       = data.get("title", "")

            if not url:
                self.send_json(400, {"error": "Missing url"}); return

            job_id = f"job_{int(time.time()*1000)}_{os.urandom(3).hex()}"
            j = new_job(job_id, url, quality, audio_only, is_playlist, title)
            with _lock:
                jobs[job_id] = j
            enqueue(job_id)

            self.send_json(200, {"job_id": job_id, "status": "queued"})

        else:
            self.send_json(404, {"error": "Not found"})


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# UTILS
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
def check_ytdlp():
    try:
        r = subprocess.run(["yt-dlp", "--version"],
                           capture_output=True, text=True, timeout=5)
        return r.returncode == 0, r.stdout.strip()
    except FileNotFoundError:
        return False, "not found"


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# ENTRY POINT
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
if __name__ == "__main__":
    ok, ver = check_ytdlp()
    print("=" * 54)
    print("  YTDownloader v4 — Local Server")
    print("=" * 54)
    print(f"  yt-dlp        : {'✅ ' + ver if ok else '❌ not found — brew install yt-dlp'}")
    print(f"  Network       : {'✅ online' if is_online() else '⚠️  offline (will wait)'}")
    print(f"  Parallel DLs  : {MAX_PARALLEL}")
    print(f"  Fragments     : {FRAGMENTS} per download")
    print(f"  Resume        : ✅ enabled (--continue --no-part)")
    print(f"  Retry         : ✅ infinite retries on network errors")
    print(f"  Playlist      : ✅ supported")
    print(f"  Save to       : {DOWNLOADS_DIR}")
    print(f"  Listening on  : http://127.0.0.1:{PORT}")
    print("=" * 54)
    print("  Ctrl+C to stop")
    print()

    srv = ThreadedHTTPServer(("127.0.0.1", PORT), Handler)

    def handle_exit(sig, frame):
        print("\nShutting down…")
        srv.shutdown()
        sys.exit(0)

    signal.signal(signal.SIGTERM, handle_exit)
    signal.signal(signal.SIGINT,  handle_exit)

    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
