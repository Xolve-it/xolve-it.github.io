"""Writes the Xolve toolbar into every page, so it is the same everywhere.

To change the menu: edit LINKS (or PAGES for a page's title and way back), then run
    python scripts/toolbar.py
The look is css/nav.css and the phone menu is js/nav.js. If you change either, raise its number in HEAD.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

HEAD = '<link rel="stylesheet" href="/css/nav.css?v=5">\n<script src="/js/nav.js?v=2"></script><script src="/js/motion.js?v=2"></script>\n'

LINKS = [  # (key, address, words)
    ("fin", "/#fin", "Fin Xolutions"),
    ("tech", "/#tech", "Tech Xolutions"),
    ("process", "/#process", "How we Xolve it"),
    ("work", "/#work", "Work"),
    ("team", "/#team", "Team"),
    ("gigs", "/gigs/", "AI Gigs"),
    ("contact", "/#contact", "Contact"),
]

ALL = "\u2190 All Xolutions"
PAGES = {  # page: (menu item it belongs to, title, words of the way back, where it goes)
    "index.html": None,
    "budget/index.html": ("fin", "Fin Xolution \u00b7 Budget Planner", ALL, "/#fin"),
    "budget/privacy/index.html": ("fin", "Budget Planner \u00b7 Privacy", "\u2190 Back to the planner", "/budget/"),
    "budget/signin/index.html": ("fin", "Budget Planner \u00b7 Your account", "\u2190 Back to the planner", "/budget/"),
    "invoices/index.html": ("fin", "Fin Xolution \u00b7 Invoice Maker", ALL, "/#fin"),
    "gigs/index.html": ("gigs", "Tech Xolution \u00b7 AI Gigs", ALL, "/#tech"),
    "start/budget/index.html": ("fin", "Budget Plus", "\u2190 Budget Planner", "/budget/"),
    "start/finance/index.html": ("fin", "Fin Xolution \u00b7 Financial Model", ALL, "/#fin"),
    "start/finance/detailed/index.html": ("fin", None, None, None),  # the form has its own strip
    "start/ledger/index.html": ("fin", "Fin Xolution \u00b7 Ledger Terminal", ALL, "/#fin"),
    "start/tax/index.html": ("fin", "Fin Xolution \u00b7 E-Invoicing and Tax", ALL, "/#fin"),
    "start/website/index.html": ("tech", "Tech Xolution \u00b7 Website", ALL, "/#tech"),
    "partners/index.html": (None, "Partner with Xolve", "\u2190 Back to Xolve", "/#partners"),
    "404.html": (None, None, None, None),  # shown when an address doesn't exist
    "start/cloud/index.html": ("tech", "Cloud Xolution", ALL, "/#xolutions"),
}
BACK_ID = {"invoices/index.html": "back", "budget/signin/index.html": "logoLink"}  # used by those pages' scripts


def toolbar(page):
    info = PAGES[page]
    home = info is None
    here = lambda href: href[1:] if home and href.startswith("/#") else href
    links = "\n".join(
        f'      <a href="{here(href)}"{" aria-current=" + chr(34) + ("page" if key == "gigs" else "true") + chr(34) + " class=" + chr(34) + "is-active" + chr(34) if info and info[0] == key else ""}>{words}</a>'
        for key, href, words in LINKS)
    out = f'''<header class="top" {'id="top" ' if home else ''}data-xfield="compact">
{'  <span class="top__progress" aria-hidden="true"></span>' + chr(10) if home else ''}  <div class="wrap top__inner">
    <a class="top__logo" href="/" aria-label="Xolve home">
      <img src="/assets/brand/xolve-wordmark-reversed.svg" alt="Xolve" width="120" height="40">
    </a>
    <nav class="top__nav" id="nav" aria-label="Main">
{links}
      <span class="top__sep" aria-hidden="true"></span>
      <a class="top__vyx" href="https://x-vyxen.pages.dev/" target="_blank" rel="noopener" aria-label="Vyxen, a Xolve company (opens its own site)"><span class="top__vyx-star" aria-hidden="true">\u2726</span>Vyxen<span class="top__vyx-go" aria-hidden="true">\u2197</span></a>
    </nav>
    <a class="btn btn--neon btn--sm top__cta" href="{here("/#xolutions")}">Xolve it</a>
    <button class="top__menu" type="button" aria-controls="nav" aria-expanded="false" aria-label="Open menu">
      <span></span><span></span>
    </button>
  </div>
</header>'''
    if info and info[1]:
        bid = f' id="{BACK_ID[page]}"' if page in BACK_ID else ""
        out += f'''
<div class="crumb">
  <div class="wrap crumb__in">
    <a class="crumb__back"{bid} href="{info[3]}">{info[2]}</a>
    <span class="crumb__title">{info[1]}</span>
  </div>
</div>'''
    return out


OLD = re.compile(r'<header class="(?:top|acct-top)"[^>]*>.*?</header>(?:\n<div class="crumb">.*?</div>\n</div>)?', re.S)
OLD_HEAD = re.compile(r'<link rel="stylesheet" href="/css/nav\.css[^>]*>\n<script src="/js/nav\.js[^\n]*\n')

if "--write" not in __import__("sys").argv:
    raise SystemExit("This rewrites the toolbar on every page. Run it with --write to do that.")

for page in PAGES:
    path = ROOT / page
    raw = path.read_bytes().decode("utf-8")
    crlf = "\r\n" in raw
    was = html = raw.replace("\r\n", "\n")
    bar = toolbar(page)
    if OLD.search(html):
        html = OLD.sub(lambda m: bar, html, count=1)
    else:  # first time on this page: straight after <body>
        html = re.sub(r"(<body[^>]*>\n)", lambda m: m.group(1) + bar + "\n", html, count=1)
    html = OLD_HEAD.sub("", html)
    first = re.search(r'<link rel="stylesheet" href="/css/', html).start()
    at = html.find("\n", first) + 1 if 'href="/css/style.css"' in html[first:first + 60] else first
    html = html[:at] + HEAD + html[at:]
    if html != was:
        path.write_bytes((html.replace("\n", "\r\n") if crlf else html).encode("utf-8"))
        print("updated", page)
