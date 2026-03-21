#!/bin/bash
cd "$(dirname "$0")"
echo "================================"
echo "  YTDownloader v4 Server"
echo "================================"
command -v python3 &>/dev/null || { echo "❌ python3 not found"; exit 1; }
command -v yt-dlp  &>/dev/null || { echo "⚠️  Installing yt-dlp…"; pip3 install -q yt-dlp; }
command -v ffmpeg  &>/dev/null || echo "⚠️  ffmpeg missing — run: brew install ffmpeg"
python3 server.py
