"""Check RC04 and older entries over HTTP under a project-site prefix."""
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from hashlib import sha256
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from urllib.parse import urljoin
from urllib.request import build_opener, ProxyHandler

ROOT = Path(__file__).resolve().parent.parent
ENTRIES = ("rc04.html", "rc03.html", "rc03-rec.html")
MIME_TYPES = {
    ".html": {"text/html"}, ".js": {"text/javascript", "application/javascript"},
    ".png": {"image/png"}, ".webp": {"image/webp"}, ".jpg": {"image/jpeg"},
}


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.sources = []

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag in ("script", "img") and "src" in attrs:
            self.sources.append(attrs["src"])
        if tag == "a" and attrs.get("href") == "rc03.html":
            self.sources.append(attrs["href"])


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    handler = partial(QuietHandler, directory=ROOT.parent)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        prefix = f"/{ROOT.name}/"
        base = f"http://127.0.0.1:{server.server_port}{prefix}"
        opener = build_opener(ProxyHandler({}))
        checked = set()

        def check_url(url):
            assert url.startswith(base), url
            name = url.removeprefix(base)
            path = ROOT / name
            with opener.open(url, timeout=10) as response:
                assert response.status == 200
                mime = response.headers.get_content_type()
                assert mime in MIME_TYPES[path.suffix], (name, mime)
                assert response.read() == path.read_bytes(), name
            return name

        try:
            for entry in ENTRIES:
                checked.add(check_url(base + entry))
                parser = Assets()
                parser.feed((ROOT / entry).read_text())
                checked.update(check_url(urljoin(base + entry, source)) for source in parser.sources)

            manifest = json.loads((ROOT/"asset-manifest.json").read_text())
            images = []
            for item in manifest:
                image = ROOT / item["path"]
                assert sha256(image.read_bytes()).hexdigest() == item["sha256"], image
                images.append(item["path"])
            media = ROOT / "addons/upper-body/media"
            extra = [p.relative_to(ROOT).as_posix() for p in media.rglob("*") if p.is_file()]
            with ThreadPoolExecutor(max_workers=6) as pool:
                checked.update(pool.map(check_url, (base + img for img in images + extra)))
            assert len(images) == 139 and len(extra) == 90
            print(json.dumps({"prefix": prefix, "entries": ENTRIES, "checkedURLs":len(checked),
                              "legacyImages": len(images), "rc04Images": len(extra), "http": "pass"}))
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
