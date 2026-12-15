"""The web viewer over HTTPS: https://localhost:30002/

    uv run python -m tools.serve

Serves viewer/ at /, out/frames/ at /frames/ and reference/ at /reference/, with the repo's shared
mkcert certificate (infra/certs/, created by ./lab setup). Standard library only. Ctrl+C stops it.
"""

from __future__ import annotations

import ssl
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

from beach import config

MOUNTS = {"frames": config.FRAMES_DIR, "reference": config.REFERENCE_DIR}


class Handler(SimpleHTTPRequestHandler):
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
