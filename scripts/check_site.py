#!/usr/bin/env python3
"""Static site consistency and claim-discipline check for investor/*.html."""
from __future__ import annotations

import html.parser
import pathlib
import re
import sys

PAGES = [
    "index.html",
    "how-it-works.html",
    "evidence.html",
    "status.html",
    "business.html",
    "contact.html",
]

EXPECTED_NON_CLAIMS = [
    (
        "Host Kernel 0-Days & WSL2 Dev Boundary: Linux namespaces share the host kernel, "
        "and WSL2 is our development environment rather than a production security boundary. "
        "A disposable VM worker (M7) is required before testing unknown third-party packages."
    ),
    (
        "Universal Safety Guarantee: Passing pre-install tests proves observed behavior on "
        "defined tasks and a pinned runtime \u2014 not an unconditional guarantee that a "
        "non-deterministic agent will behave identically on unseen inputs."
    ),
    (
        "No Auto-Granted Permissions & Authorized Channels: Observed behavior never "
        "automatically grants runtime permissions. If an operator explicitly authorizes an "
        "upstream API, tesseract enforces the gateway boundary and scans for lures, but "
        "cannot judge arbitrary prompt semantics alone."
    ),
]


class PageInspector(html.parser.HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.ids: set[str] = set()
        self.hrefs: list[str] = []
        self.inline_styles: list[str] = []
        self.inline_scripts: int = 0
        self.scripts: list[str] = []
        self.stylesheets: list[str] = []
        self.csp: list[str] = []
        self.description: list[str] = []
        self.title_chunks: list[str] = []
        self.aria_current_hrefs: list[str] = []
        self._in_title = False
        self._in_inline_script = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        amap = dict(attrs)
        if "id" in amap and amap["id"]:
            self.ids.add(amap["id"])
        if "style" in amap:
            self.inline_styles.append(f"<{tag} style=...>")
        if tag == "a" and amap.get("href") is not None:
            href = amap["href"] or ""
            self.hrefs.append(href)
            if amap.get("aria-current") == "page":
                self.aria_current_hrefs.append(href)
        elif tag == "meta":
            if (amap.get("http-equiv") or "").lower() == "content-security-policy":
                self.csp.append(amap.get("content") or "")
            if (amap.get("name") or "").lower() == "description":
                self.description.append(amap.get("content") or "")
        elif tag == "link":
            rel = (amap.get("rel") or "").lower()
            if rel in ("stylesheet", "preconnect"):
                self.stylesheets.append(f"{rel}:{amap.get('href') or ''}")
        elif tag == "script":
            src = amap.get("src")
            if src:
                self.scripts.append(src)
            else:
                self._in_inline_script = True
                self.inline_scripts += 1
        elif tag == "title":
            self._in_title = True

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False
        elif tag == "script":
            self._in_inline_script = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_chunks.append(data)


def norm_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def extract_block(raw: str, tag: str, cls: str) -> str | None:
    m = re.search(rf"<{tag}\b[^>]*class=\"[^\"]*\b{re.escape(cls)}\b[^\"]*\"[^>]*>[\s\S]*?</{tag}>", raw)
    return m.group(0) if m else None


def normalize_chrome(block: str) -> str:
    cleaned = re.sub(r'\s+aria-current="page"', "", block)
    return norm_ws(cleaned)


def parse_legacy_hashes(js_text: str) -> dict[str, str]:
    m = re.search(r"const LEGACY_HASHES\s*=\s*\{([\s\S]*?)\};", js_text)
    if not m:
        raise ValueError("LEGACY_HASHES table not found in tesseract-plate.js")
    pairs = re.findall(r'"([^"]+)"\s*:\s*"([^"]+)"', m.group(1))
    if not pairs:
        raise ValueError("LEGACY_HASHES table is empty")
    return dict(pairs)


def extract_non_claims(status_html: str) -> list[str]:
    m = re.search(r'<ul[^>]*id="nonClaimsList"[^>]*>([\s\S]*?)</ul>', status_html)
    if not m:
        return []
    items = re.findall(r"<li>([\s\S]*?)</li>", m.group(1))
    cleaned: list[str] = []
    for item in items:
        # Remove aria-hidden symbol spans before stripping remaining tags.
        no_sym = re.sub(r'<span[^>]*aria-hidden="true"[^>]*>[\s\S]*?</span>', "", item)
        text = re.sub(r"<[^>]+>", "", no_sym)
        # Decode common HTML entities via html module.
        import html as html_mod
        cleaned.append(norm_ws(html_mod.unescape(text)))
    return cleaned


def main() -> int:
    site_dir = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "investor")
    if not site_dir.is_dir():
        print(f"error: directory not found: {site_dir}", file=sys.stderr)
        return 1

    missing = [p for p in PAGES if not (site_dir / p).is_file()]
    if missing:
        print(f"missing page: {missing[0]}", file=sys.stderr)
        return 1

    raw_by_page: dict[str, str] = {}
    parsed_by_page: dict[str, PageInspector] = {}
    errors: list[str] = []

    for page in PAGES:
        raw = (site_dir / page).read_text(encoding="utf-8")
        raw_by_page[page] = raw
        inspector = PageInspector()
        inspector.feed(raw)
        parsed_by_page[page] = inspector

        if inspector.inline_styles:
            errors.append(f"{page}: inline style attributes forbidden ({inspector.inline_styles[0]})")
        if inspector.inline_scripts:
            errors.append(f"{page}: inline <script> blocks forbidden ({inspector.inline_scripts})")

    # Shared chrome, CSP, stylesheets, scripts.
    base_header = extract_block(raw_by_page["index.html"], "header", "masthead")
    base_footer = extract_block(raw_by_page["index.html"], "footer", "colophon")
    if not base_header:
        errors.append("index.html: missing <header class=\"masthead\">")
    if not base_footer:
        errors.append("index.html: missing <footer class=\"colophon\">")

    base_p = parsed_by_page["index.html"]
    titles: dict[str, str] = {}
    descs: dict[str, str] = {}

    for page in PAGES:
        p = parsed_by_page[page]
        hdr = extract_block(raw_by_page[page], "header", "masthead")
        ftr = extract_block(raw_by_page[page], "footer", "colophon")
        if base_header and (not hdr or normalize_chrome(hdr) != normalize_chrome(base_header)):
            errors.append(f"{page}: masthead differs from index.html")
        if base_footer and (not ftr or normalize_chrome(ftr) != normalize_chrome(base_footer)):
            errors.append(f"{page}: footer differs from index.html")
        if p.csp != base_p.csp or not p.csp:
            errors.append(f"{page}: CSP meta differs from index.html")
        if p.stylesheets != base_p.stylesheets:
            errors.append(f"{page}: font/stylesheet links differ from index.html")
        if p.scripts != base_p.scripts:
            errors.append(f"{page}: script list differs from index.html")

        title = norm_ws("".join(p.title_chunks))
        desc = norm_ws(p.description[0]) if p.description else ""
        if not title:
            errors.append(f"{page}: missing <title>")
        elif title in titles.values():
            errors.append(f"{page}: duplicate <title> ({title!r})")
        titles[page] = title
        if not desc:
            errors.append(f"{page}: missing meta description")
        elif desc in descs.values():
            errors.append(f"{page}: duplicate meta description")
        descs[page] = desc

        if page == "index.html":
            if p.aria_current_hrefs:
                errors.append(f"index.html: should not have aria-current=\"page\" ({p.aria_current_hrefs})")
        else:
            if p.aria_current_hrefs != [page]:
                errors.append(f"{page}: expected aria-current=\"page\" on [{page!r}], got {p.aria_current_hrefs}")

    # Internal links and fragment targets.
    link_count = 0
    for page in PAGES:
        p = parsed_by_page[page]
        for href in p.hrefs:
            if href.startswith(("http://", "https://", "mailto:")):
                continue
            link_count += 1
            if href == "#":
                continue
            if href.startswith("#"):
                frag = href[1:]
                if frag not in p.ids:
                    errors.append(f"{page}: broken anchor {href!r}")
                continue
            target_page, _, frag = href.partition("#")
            if target_page not in parsed_by_page:
                errors.append(f"{page}: broken internal page link {href!r}")
                continue
            if frag and frag not in parsed_by_page[target_page].ids:
                errors.append(f"{page}: broken cross-page anchor {href!r}")

    # Legacy hash targets from tesseract-plate.js.
    js_path = site_dir / "tesseract-plate.js"
    try:
        legacy = parse_legacy_hashes(js_path.read_text(encoding="utf-8"))
        for old_hash, target in legacy.items():
            target_page, _, frag = target.partition("#")
            if target_page not in parsed_by_page:
                errors.append(f"LEGACY_HASHES[{old_hash!r}]: missing page {target_page!r}")
            elif frag and frag not in parsed_by_page[target_page].ids:
                errors.append(f"LEGACY_HASHES[{old_hash!r}]: missing anchor #{frag} in {target_page}")
    except Exception as exc:
        errors.append(str(exc))

    # Verbatim "What we do not claim" check on status.html.
    got_non_claims = extract_non_claims(raw_by_page["status.html"])
    if got_non_claims != EXPECTED_NON_CLAIMS:
        errors.append(
            "status.html: 'What we do not claim' list does not match verbatim baseline "
            f"(got {len(got_non_claims)} items)"
        )

    if errors:
        for err in errors:
            print(f"error: {err}", file=sys.stderr)
        return 1

    print(f"site: ok ({len(PAGES)} pages, {link_count} internal links)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
