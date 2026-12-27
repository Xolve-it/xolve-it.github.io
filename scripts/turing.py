"""Turing roles for AI Gigs.

live()        reads every open contract role from Turing's own public jobs page data. No sign-in, so
              the online updater can do it. Used by update_gigs.py.
LINKS         scripts/turing-links.json holds Xolve's own referral link for each role. Only a
              signed-in member can create one, so a small Chrome add-on on the Xolve PC (the folder
              Documents/Cl C/xolve-turing-addon) fetches them for roles that are new, and saves them
              to Downloads/xolve-turing/report.json. Until then a new role uses Turing's plain link.
take_links()  checks that report and adds the good links. Used by publish_gigs.py on the same PC.

    python scripts/turing.py check    used by the GitHub Action: fails when a board has gone quiet
"""
import datetime as dt
import html
import json
import re
import sys
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LINKS = ROOT / "scripts" / "turing-links.json"
REPORT = Path.home() / "Downloads" / "xolve-turing" / "report.json"
SITE = "https://work.turing.com"
AGENT = "xolve-gigs-updater/1.0"


def live():
    """Every open role, newest details, straight from Turing. Raises if the list is not complete."""
    jobs, total = {}, None
    for page in range(1, 40):
        ask = {"searchQuery": "", "expertise": [], "location": [], "engagement": [], "paymentModel": [], "place": [], "priorityOnly": False,
               "recentOnly": False, "payMin": None, "payMax": None, "pageNumber": page, "pageSize": 100, "sortingCriteria": "priority"}
        req = urllib.request.Request(SITE + "/api/jobs/all", data=json.dumps(ask).encode(),
                                     headers={"User-Agent": AGENT, "Accept": "application/json", "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as r:
            got = json.load(r)
        total = got.get("totalCount", 0)
        for j in got.get("jobs") or []:
            jobs[str(j["id"])] = j
        if len(jobs) >= total or not got.get("jobs"):
            break
    if not jobs or len(jobs) < total * 0.95:  # a role or two can open or close while we read
        raise RuntimeError(f"only {len(jobs)} of {total} roles came back")
    return list(jobs.values())


def links():
    return json.loads(LINKS.read_text(encoding="utf-8"))


def roles():
    """The live roles with the link to use for each. The same title posted many times is shown once."""
    codes, out, seen = links(), [], set()
    for j in sorted(live(), key=lambda j: str(j["id"]) not in codes):  # a copy we have our own link for wins
        title = (j.get("title") or "").strip()
        if not title or title.lower() in seen:
            continue
        seen.add(title.lower())
        code = codes.get(str(j["id"]))
        out.append({**j, "title": title, "link": f"{SITE}/r/{code}" if code else f"{SITE}/jobs?jobId={j['id']}"})
    return out


def plain(s):
    return re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFKC", html.unescape(s or "")).lower()).strip()


def opens_as(code):
    """The title a referral link opens with (its page is public)."""
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{SITE}/r/{code}", headers={"User-Agent": AGENT}), timeout=25) as r:
                m = re.search(r"<title>(.*?)</title>", r.read().decode("utf-8", "replace"), re.S)
            return re.sub(r"\s*-\s*Turing\s*$", "", html.unescape(m.group(1)).strip()) if m else ""
        except Exception:
            continue
    return ""


def take_links():
    """Add the add-on's new referral links, if there are any. Returns a line for the log."""
    if not REPORT.exists():
        return ""
    try:
        new = {str(int(i)): c for i, c in json.loads(REPORT.read_text(encoding="utf-8"))["links"].items() if re.fullmatch(r"[\w-]{6,20}", str(c))}
    except (ValueError, KeyError, TypeError, AttributeError):
        return "Turing links: the report could not be read"
    titles = {str(j["id"]): j.get("title") for j in live()}
    todo = [i for i in new if titles.get(i)]
    with ThreadPoolExecutor(6) as pool:
        names = list(pool.map(lambda i: opens_as(new[i]), todo))
    good = {i: new[i] for i, name in zip(todo, names) if plain(name) and plain(name) == plain(titles[i])}  # must open the right role
    LINKS.write_text(json.dumps({**links(), **good}, indent=0) + "\n", encoding="utf-8")
    return f"Turing links: {len(good)} of {len(new)} added"


def check():
    """For the GitHub Action: fail (so GitHub sends an email) when a board has gone quiet."""
    now, late = dt.datetime.now(dt.timezone.utc), []
    for board, when in json.loads((ROOT / "gigs" / "gigs.json").read_text(encoding="utf-8")).get("checked", {}).items():
        hours = (now - dt.datetime.fromisoformat(when.replace("Z", "+00:00"))).total_seconds() / 3600
        if hours > 24:
            late.append(f"{board} last answered {hours:.0f} hours ago. Its roles come off the page after 3 days.")
    for x in late:
        print(f"::error title=AI Gigs is going out of date::{x}")
    if not late:
        print("AI Gigs: every board is fresh")
    return 1 if late else 0


if __name__ == "__main__":
    sys.exit(check() if sys.argv[1:] == ["check"] else print(__doc__))
