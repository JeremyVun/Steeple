#!/bin/sh
# Double-click to view the job board prototype. Leave this window open while you use it.
cd "$(dirname "$0")" || exit 1
( sleep 1; /usr/bin/open "http://127.0.0.1:8765/s/index.html" ) &
exec /usr/bin/python3 -m http.server 8765 --bind 127.0.0.1
