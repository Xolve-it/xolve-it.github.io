"""Tells search engines which pages Xolve has and which address is the official one.

Writes the official address (canonical and og:url) into each page below, and the list of pages (sitemap.xml).
Added a page, or moved to a new domain name? Change PAGES or SITE (and the address in robots.txt), then run
    python scripts/search.py
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://xolve-it.pages.dev"
PAGES = ["", "budget/", "invoices/", "gigs/", "start/finance/", "start/finance/detailed/", "start/ledger/",
         "start/tax/", "start/website/", "start/cloud/", "start/budget/", "budget/privacy/"]
OLD = re.compile(r'<link rel="canonical"[^>]*>\n|<meta property="og:url"[^>]*>\n')

for page in PAGES:
    path = ROOT / page / "index.html"
    raw = path.read_bytes().decode("utf-8")
    html = OLD.sub("", raw.replace("\r\n", "\n"))
    url = f"{SITE}/{page}"
    tags = f'<link rel="canonical" href="{url}">\n<meta property="og:url" content="{url}">\n'
    html, n = re.subn(r'(<meta name="description"[^>]*>\n)', lambda m: m.group(1) + tags, html, count=1)
    assert n == 1, f"{page}: no description to put the address after"
    if "\r\n" in raw:
        html = html.replace("\n", "\r\n")
    if html != raw:
        path.write_bytes(html.encode("utf-8"))
        print("updated", page or "home")

urls = "\n".join(f"  <url><loc>{SITE}/{p}</loc></url>" for p in PAGES)
(ROOT / "sitemap.xml").write_text(
    f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{urls}\n</urlset>\n',
    encoding="utf-8", newline="\n")
