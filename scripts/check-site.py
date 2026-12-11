"""Validate generated HTML, local assets, fragments and landing-page isolation.

Run after `python -m mkdocs build --strict`. Uses only the Python standard library.
"""
from html.parser import HTMLParser
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
ORIGIN = "https://yash19815.github.io"
PREFIX = "/cli-ping/"


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__(convert_charrefs=True)
        self.path = path
        self.ids = set()
        self.links = []
        self.errors = []
        self.h1 = 0
        self.lang = None
        self.tags = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        self.tags.append((tag, values))
        if len(values) != len(attrs):
            self.errors.append(f"line {self.getpos()[0]}: duplicate attribute")
        if "id" in values:
            if values["id"] in self.ids:
                self.errors.append(f"duplicate id: {values['id']}")
            self.ids.add(values["id"])
        if tag == "html":
            self.lang = values.get("lang")
        if tag == "h1":
            self.h1 += 1
        if tag == "img" and "alt" not in values:
            self.errors.append("image missing alt")
        for attr in ("href", "src", "poster"):
            if values.get(attr):
                self.links.append(values[attr])


def resolve(source, value):
    parsed = urlsplit(value)
    if parsed.scheme or parsed.netloc:
        if parsed.scheme in ("http", "https") and f"{parsed.scheme}://{parsed.netloc}" == ORIGIN:
            if not parsed.path.startswith(PREFIX):
                raise ValueError(f"URL escapes project subpath: {value}")
            target = SITE / unquote(parsed.path[len(PREFIX):])
        else:
            return None, None
    elif parsed.path.startswith("/"):
        if not parsed.path.startswith(PREFIX):
            raise ValueError(f"root-relative URL breaks project deployment: {value}")
        target = SITE / unquote(parsed.path[len(PREFIX):])
    else:
        target = source.parent / unquote(parsed.path) if parsed.path else source
    target = target.resolve()
    if not target.is_relative_to(SITE.resolve()):
        raise ValueError(f"local link escapes website: {value}")
    if target.is_dir():
        target = target / "index.html"
    return target, unquote(parsed.fragment)


def main():
    errors = []
    pages = {}
    for path in SITE.rglob("*.html"):
        page = Page(path)
        page.feed(path.read_text(encoding="utf-8"))
        pages[path.resolve()] = page
        errors.extend(f"{path.relative_to(SITE)}: {e}" for e in page.errors)
        if not page.lang:
            errors.append(f"{path.relative_to(SITE)}: missing document language")
    if not pages:
        raise SystemExit("No generated HTML. Run mkdocs build --strict first.")
    checked = 0
    for path, page in pages.items():
        for link in page.links:
            try:
                target, fragment = resolve(path, link)
                if target is None:
                    continue
                checked += 1
                if not target.is_file():
                    errors.append(f"{path.relative_to(SITE)}: missing {link}")
                elif fragment and target in pages and fragment not in pages[target].ids:
                    errors.append(f"{path.relative_to(SITE)}: missing fragment {link}")
            except ValueError as exc:
                errors.append(f"{path.relative_to(SITE)}: {exc}")
    for path in SITE.rglob("*.css"):
        for asset in re.findall(r"url\(['\"]?([^)'\"]+)", path.read_text(encoding="utf-8")):
            target, _ = resolve(path, asset)
            if target and not target.is_file():
                errors.append(f"{path.relative_to(SITE)}: missing CSS asset {asset}")
    home = pages[(SITE / "index.html").resolve()]
    if home.h1 != 1:
        errors.append(f"index.html: expected 1 h1, found {home.h1}")
    meta = {attrs.get("name", attrs.get("property")): attrs.get("content")
            for tag, attrs in home.tags if tag == "meta"}
    for name in ("description", "og:type", "og:title", "og:description", "og:url",
                 "og:image", "og:image:alt", "twitter:card", "twitter:title",
                 "twitter:description", "twitter:image", "twitter:image:alt"):
        if not meta.get(name):
            errors.append(f"index.html: missing SEO metadata {name}")
    canonical = [a.get("href") for t, a in home.tags if t == "link" and a.get("rel") == "canonical"]
    if canonical != [ORIGIN + PREFIX] or meta.get("og:url") != ORIGIN + PREFIX:
        errors.append("index.html: canonical/OG URL differs from deployment URL")
    for name in ("og:image", "twitter:image"):
        target, _ = resolve(SITE / "index.html", meta.get(name, ""))
        if not target or not target.is_file():
            errors.append(f"index.html: missing social image {name}")
    for tag, attrs in home.tags:
        if tag in ("script", "img", "link"):
            value = attrs.get("src", attrs.get("href", ""))
            if urlsplit(value).netloc and not (tag == "link" and attrs.get("rel") == "canonical"):
                errors.append(f"index.html: external runtime asset {value}")
    for required in ("guide/index.html", "search/search_index.json", "sitemap.xml", "robots.txt", "assets/social-preview.png"):
        if not (SITE / required).is_file():
            errors.append(f"missing site file: {required}")
    sitemap = SITE / "sitemap.xml"
    if sitemap.is_file():
        for loc in ET.parse(sitemap).iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc"):
            target, _ = resolve(SITE / "index.html", loc.text)
            if not target or not target.is_file():
                errors.append(f"invalid sitemap URL: {loc.text}")
    if (SITE / "robots.txt").read_text(encoding="utf-8").strip().splitlines()[-1] != f"Sitemap: {ORIGIN}{PREFIX}sitemap.xml":
        errors.append("robots.txt: wrong sitemap URL")
    for forbidden in ("reference", "overrides", "independent-review", "LANDING_PAGE_IMPLEMENTATION"):
        if any(forbidden in str(p.relative_to(SITE)) for p in SITE.rglob("*")):
            errors.append(f"private/source-only path in site: {forbidden}")
    if errors:
        raise SystemExit("\n".join(errors))
    print(f"ok: {len(pages)} HTML pages, {checked} local links/assets; fragments, CSS assets, sitemap, metadata isolation and documentation search files checked")


if __name__ == "__main__":
    main()
