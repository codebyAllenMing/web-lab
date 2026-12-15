"""The web viewer over HTTPS: https://localhost:30002/

    uv run python -m tools.serve

Serves viewer/ at /, out/frames/ at /frames/, reference/ at /reference/, the synthesised ambience
(out/audio/) at /audio/ and the user's music (audio/) at /music/; /tracks.json lists what there is to
play. With the repo's shared
mkcert certificate (infra/certs/, created by ./lab setup). Standard library only. Ctrl+C stops it.
"""

from __future__ import annotations

import json
import ssl
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote, urlsplit

from beach import config

MOUNTS = {"frames": config.FRAMES_DIR, "reference": config.REFERENCE_DIR, "audio": config.AUDIO_DIR,
          "music": config.MUSIC_DIR}
SOUND_FILES = (".wav", ".mp3", ".ogg", ".m4a", ".flac")


def tracks() -> list[dict]:
    """What the viewer can play: the synthesised ambience first, then any music the user has put in audio/."""
    found = []
    for mount, folder in (("audio", config.AUDIO_DIR), ("music", config.MUSIC_DIR)):
        if folder.is_dir():
            for path in sorted(folder.iterdir()):
                if path.suffix.lower() in SOUND_FILES:
                    found.append({"name": path.stem, "kind": mount, "url": f"/{mount}/{quote(path.name)}"})
    return found


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self) -> None:
        if urlsplit(self.path).path == "/tracks.json":
            body = json.dumps(tracks()).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def translate_path(self, path: str) -> str:
        parts = [p for p in unquote(urlsplit(path).path).split("/") if p not in ("", ".")]
        root = config.VIEWER_DIR
        if parts and parts[0] in MOUNTS:
            root, parts = MOUNTS[parts[0]], parts[1:]
        target = root.joinpath(*parts).resolve()
        if not target.is_relative_to(root.resolve()):  # no climbing out with ..
            return str(root / "__forbidden__")
        return str(target)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")  # frames are re-rendered all the time
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:
        if not (args and isinstance(args[0], str) and "/frames/f" in args[0]):  # 1800 frames would flood the log
            super().log_message(fmt, *args)


def main() -> None:
    for path in (config.CERT_FILE, config.KEY_FILE):
        if not path.exists():
            sys.exit(f"missing {path}: run ./lab setup at the repo root first")
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certfile=config.CERT_FILE, keyfile=config.KEY_FILE)
    server = ThreadingHTTPServer(("localhost", config.VIEWER_PORT), partial(Handler, directory=str(config.VIEWER_DIR)))
    server.socket = context.wrap_socket(server.socket, server_side=True)
    print(f"viewer: https://localhost:{config.VIEWER_PORT}/   (Ctrl+C to stop)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
