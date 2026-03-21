# YT Downloader — Safari Extension

> Download YouTube videos & playlists locally using **yt-dlp** — parallel downloads, network resilience, auto-resume, free forever.

![Safari](https://img.shields.io/badge/Safari-Extension-blue?logo=safari)
![Platform](https://img.shields.io/badge/Platform-macOS-lightgrey?logo=apple)
![License](https://img.shields.io/badge/License-MIT-green)
![yt-dlp](https://img.shields.io/badge/Powered%20by-yt--dlp-red)

---

## Features

| Feature | Details |
|---------|---------|
| 🚀 Parallel downloads | 3 simultaneous downloads (configurable) |
| ⚡ Speed boost | 8 concurrent fragment threads per download |
| 📡 Network resilience | Detects disconnects, waits, auto-resumes from exact byte |
| 📋 Playlist support | Download entire playlists — paste URL or use in-page button |
| 🎬 Quality options | 4K · 1440p · 1080p · 720p · 480p · Audio MP3 |
| 🔀 Audio+Video merge | ffmpeg always merges streams — no silent videos |
| ✕ Cancel anytime | Kill any running or queued download |
| 📁 Auto-reveal | Finder opens to your file when done |

---

## How It Works

```
Safari Extension  ──▶  Local Python Server (port 9876)  ──▶  yt-dlp  ──▶  ~/Downloads/YTDownloader/
```

The extension talks to a lightweight Python HTTP server running on your Mac. That server drives yt-dlp under the hood. **No cloud, no API keys, no rate limits.**

---

## Requirements

- macOS 12 (Monterey) or later
- Safari 15+
- Xcode 14+ (free from Mac App Store)
- Python 3 (pre-installed on macOS)
- yt-dlp + ffmpeg

---

## Installation

### 1 — Install yt-dlp and ffmpeg

```bash
brew install yt-dlp ffmpeg
```

> Don't have Homebrew? Install it from [brew.sh](https://brew.sh)

---

### 2 — Clone this repo

```bash
git clone https://github.com/YOUR_USERNAME/yt-downloader-safari.git
cd yt-downloader-safari
```

---

### 3 — Start the local server

```bash
cd server/
python3 server.py
```

You should see:

```
══════════════════════════════════════════════════════
  YTDownloader v4 — Local Server
══════════════════════════════════════════════════════
  yt-dlp        : ✅ 2024.x.x
  Network       : ✅ online
  Parallel DLs  : 3
  Fragments     : 8 per download
  Resume        : ✅ enabled
  Playlist      : ✅ supported
  Save to       : ~/Downloads/YTDownloader
  Listening on  : http://127.0.0.1:9876
══════════════════════════════════════════════════════
```

Keep this Terminal window open while downloading.

---

### 4 — Load the Safari Extension via Xcode

1. Open **Xcode**
2. **File → New → Project → macOS → Safari Extension App**
3. Set product name to `YTDownloader`
4. In the project navigator, find **`YTDownloader Extension/Resources/`**
5. **Delete** all existing placeholder files inside it (Move to Trash)
6. **Drag** all files from `extension/Resources/` into Xcode's Resources folder
   - Tick **"Copy items if needed"** ✅
7. Press **⌘R** to Build & Run
8. Open **Safari → Settings → Extensions**
9. Tick ✅ **YT Downloader**
10. Set **"Allow on: All Websites"**

---

## Usage

### In-page Download Button

A red **Download** button appears next to Like/Share on any YouTube video or playlist page.

- Click it → floating panel opens
- Pick quality → download starts immediately
- Live progress bar shows speed, ETA, and merge status

### Toolbar Popup

Click the **YT Downloader icon** in Safari's toolbar:

- All active, queued, and completed downloads visible
- **Paste any playlist URL** → Check → pick quality
- Cancel any download with **✕**
- **Clear done** removes completed entries

### Playlist Downloads

Playlist files are saved to:
```
~/Downloads/YTDownloader/Playlist Name/
  01 - Video Title [id].mp4
  02 - Video Title [id].mp4
  ...
```

---

## Network Resilience

If your internet drops mid-download:

1. Status changes to **📡 Waiting for network…** (orange)
2. Server pings `8.8.8.8` every 10 seconds waiting for connection
3. When connection returns, download **resumes from the exact byte** — not from scratch
4. Uses `--continue --no-part --retries infinite` flags

---

## Configuration

Edit the top of `server/server.py`:

```python
MAX_PARALLEL  = 3   # simultaneous downloads
FRAGMENTS     = 8   # concurrent fragments per download
NETWORK_RETRY_INTERVAL = 10   # seconds between reconnect checks
```

---

## File Structure

```
yt-downloader-safari/
├── server/
│   ├── server.py            # local HTTP server wrapping yt-dlp
│   └── start-server.sh      # convenience launcher
├── extension/
│   └── Resources/
│       ├── manifest.json
│       ├── background.js
│       ├── content.js
│       ├── popup.html
│       ├── popup.js
│       └── images/
│           ├── icon16.png
│           ├── icon48.png
│           └── icon128.png
├── .gitignore
├── LICENSE
└── README.md
```

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Green dot not showing | Run `python3 server.py` in Terminal |
| No audio in video | Run `brew install ffmpeg` |
| yt-dlp not found | `brew install yt-dlp` |
| Download button missing | Reload the YouTube tab |
| Playlist shows 0 videos | Make sure the playlist is public |
| Download stuck at 99% | ffmpeg is merging — wait a moment |

---

## Auto-start Server on Login (Optional)

Create `~/Library/LaunchAgents/com.ytdownloader.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.ytdownloader.server</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string>
    <string>/FULL/PATH/TO/server/server.py</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
```

```bash
launchctl load ~/Library/LaunchAgents/com.ytdownloader.plist
```

---

## License

MIT — free to use, modify, and distribute.

---

## Credits

- [yt-dlp](https://github.com/yt-dlp/yt-dlp) — the engine behind all downloads
- [ffmpeg](https://ffmpeg.org) — audio/video merging
