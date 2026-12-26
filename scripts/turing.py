"""Keeps the Turing roles on AI Gigs fresh.

Turing shows its contract roles only to signed-in members, so this is the one board the
online updater can't read. Once a day the "Turing roles for AI Gigs" task runs two commands,
with one visit to Xolve's signed-in Turing page in Chrome in between:

    python scripts/turing.py code            syncs with GitHub, prints the script for the jobs page
    python scripts/turing.py save FILE.json  checks what the page reported, then publishes it

The page script reports only what changed: roles that closed, roles that are new (each with its
own referral link) and roles whose title, countries or date changed. "save" refuses a report that
looks wrong, and opens every new link to make sure it shows the right role before publishing.

Runs only in the bot copy of the site (the folder with a .gigs-bot file), because it resets that
copy to GitHub's version each time.  "check" is used by the GitHub Action: see the end.
"""
import datetime as dt
import html
import json
import re
import subprocess
import sys
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ROLES = ROOT / "scripts" / "turing-roles.json"
LINK = "https://work.turing.com/r/"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

PAGE_SCRIPT = r"""
(() => {
  const KNOWN = "@KNOWN@", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const known = new Map(KNOWN.split(",").filter(Boolean).map((x) => x.split(":")));
  const mark = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)) % 1679616; return h.toString(36); };
  const row = (j) => ({ id: j.id, title: (j.title || "").trim(), roleGroup: j.roleGroup || "", locationType: j.locationType || "", createdDate: (j.createdDate || "").slice(0, 10), places: j.places || [] });
  const sign = (r) => mark([r.title, r.roleGroup, r.locationType, r.createdDate, r.places.join(";")].join("|"));
  const jobOf = (a) => { let f = a[Object.keys(a).find((k) => k.startsWith("__reactFiber"))]; for (let i = 0; i < 10 && f; i++) { const p = f.memoizedProps || {}; if (p.job && p.job.id) return p.job; f = f.return; } return null; };
  const link = async (id, n) => {
    const f = document.createElement("iframe"); let code = "";
    f.style.cssText = `position:fixed;left:${n * 8}px;top:0;width:1300px;height:750px;opacity:.02;pointer-events:none;z-index:9`;
    f.src = "/jobs?jobId=" + id; document.body.append(f);
    try {
      let b; for (let i = 0; i < 100 && !b; i++) { await sleep(250); b = [...(f.contentDocument ? f.contentDocument.querySelectorAll("button") : [])].find((x) => /Share & earn/i.test(x.textContent)); }
      if (b) { await sleep(500); b.click(); for (let i = 0; i < 60 && !code; i++) { await sleep(200); const v = [...f.contentDocument.querySelectorAll("input")].map((x) => x.value).find((x) => /turing\.com\/r\//.test(x)); if (v) code = v.split("/r/")[1]; } }
    } catch (e) { /* reported as failed below */ }
    f.remove(); return code;
  };
  const st = window.__xt = { step: "loading", done: false };
  (async () => {
    for (let i = 0; i < 80 && !document.querySelector("article"); i++) await sleep(300);
    if (!document.querySelector("article")) return { problem: "no roles on the page; Turing is probably signed out", at: location.pathname };
    for (let idle = 0; idle < 8;) { const b = [...document.querySelectorAll("button")].find((x) => /load more/i.test(x.textContent) && !x.disabled); if (b) { b.click(); idle = 0; await sleep(900); } else { idle++; await sleep(500); } }
    const total = Number((document.body.innerText.match(/(\d+)\s+roles/) || [])[1] || 0);
    const live = [...document.querySelectorAll("article")].map(jobOf).filter(Boolean).map(row);
    const ids = new Set(live.map((r) => String(r.id)));
    const titles = new Set(live.filter((r) => known.has(String(r.id))).map((r) => r.title.toLowerCase()));
    const fresh = []; // the same role is often posted many times: one is enough
    for (const r of live) { const t = r.title.toLowerCase(); if (!known.has(String(r.id)) && !titles.has(t)) { titles.add(t); fresh.push(r); } }
    const failed = [], queue = fresh.slice();
    await Promise.all([0, 1, 2].map(async (n) => { while (queue.length) { st.step = `links: ${queue.length} to go`; const r = queue.shift(); r.code = await link(r.id, n); if (!r.code) failed.push(r.id); } }));
    return { total, read: live.length, closed: [...known.keys()].filter((id) => !ids.has(id)).map(Number),
      changed: live.filter((r) => known.has(String(r.id)) && known.get(String(r.id)) !== sign(r)), fresh: fresh.filter((r) => r.code), failed };
  })().catch((e) => ({ problem: String(e) })).then((out) => {
    const a = document.createElement("article"); a.textContent = "REPORT " + JSON.stringify(out) + " END"; document.body.innerHTML = ""; document.body.append(a);
    st.step = "ready"; st.done = true;
  });
  return "started";
})()
"""


def run(*args, check=True):
    r = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW)
    if check and r.returncode:
        raise SystemExit(f"{' '.join(args[:3])} failed: {(r.stderr or r.stdout).strip()[-400:]}")
    return r


def load():
    return json.loads(ROLES.read_text(encoding="utf-8"))


def sign(r):  # the same short fingerprint the page script makes
    h = 7
    for c in "|".join([r["title"], r.get("roleGroup", ""), r.get("locationType", ""), r.get("createdDate", ""), ";".join(r.get("places", []))]):
        h = (h * 31 + ord(c)) % 1679616
    out = ""
    while True:
        h, d = divmod(h, 36)
        out = "0123456789abcdefghijklmnopqrstuvwxyz"[d] + out
        if not h:
            return out


def sync():
    if not (ROOT / ".gigs-bot").exists():
        raise SystemExit(f"{ROOT} is not the bot copy (no .gigs-bot file), so nothing was done")
    run("git", "fetch", "-q", "origin", "main")
    run("git", "reset", "-q", "--hard", "origin/main")


def page_script(leave_out=()):
    known = ",".join(f"{r['id']}:{sign(r)}" for r in load()["roles"] if r["id"] not in leave_out)
    return re.sub(r"\n\s*", "\n", PAGE_SCRIPT.replace("@KNOWN@", known)).strip()


def plain(s):
    return re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFKC", html.unescape(s or "")).lower()).strip()


def opens_as(link):
    """The title a referral link opens with (its page is public)."""
    for _ in range(3):
        try:
            req = urllib.request.Request(link, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=25) as r:
                m = re.search(r"<title>(.*?)</title>", r.read().decode("utf-8", "replace"), re.S)
            return re.sub(r"\s*-\s*Turing\s*$", "", html.unescape(m.group(1)).strip()) if m else ""
        except Exception:
            continue
    return ""


def clean(r):
    """Keep only the fields we use, as plain short text."""
    t = lambda k, n: str(r.get(k) or "").strip()[:n]
    return {"id": int(r["id"]), "title": t("title", 200), "roleGroup": t("roleGroup", 80), "locationType": t("locationType", 20),
            "createdDate": t("createdDate", 10), "pay": "", "places": [str(p)[:60] for p in (r.get("places") or [])][:250]}


def apply(snap, rep):
    """The new snapshot, or an explanation of why the report can't be trusted."""
    if rep.get("problem"):
        raise SystemExit(f"Nothing published. The page said: {rep['problem']}")
    roles = {r["id"]: r for r in snap["roles"]}
    closed = [i for i in map(int, rep["closed"]) if i in roles]
    if rep["read"] < 50 or rep["read"] < rep["total"]:
        raise SystemExit(f"Nothing published. Only {rep['read']} of {rep['total']} roles were read; load the page again and retry")
    if len(closed) > len(roles) * 0.6:
        raise SystemExit(f"Nothing published. {len(closed)} of {len(roles)} roles look closed, which is too many to be true")
    for i in closed:
        del roles[i]
    for r in map(clean, rep["changed"]):
        if r["id"] in roles and r["title"]:
            roles[r["id"]] = {**r, "link": roles[r["id"]]["link"]}
    fresh = [{**clean(r), "link": LINK + r["code"]} for r in rep["fresh"] if re.fullmatch(r"[\w-]{6,20}", r.get("code") or "")]
    with ThreadPoolExecutor(6) as pool:
        names = list(pool.map(lambda r: opens_as(r["link"]), fresh))
    good = [r for r, name in zip(fresh, names) if r["title"] and plain(name) == plain(r["title"])]
    for r in good:
        roles[r["id"]] = r
    note = f"{len(closed)} closed, {len(good)} new, {len(rep['changed'])} changed, {len(rep['failed']) + len(fresh) - len(good)} to retry tomorrow; {len(roles)} roles now"
    return {"captured": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "source": snap["source"],
            "roles": sorted(roles.values(), key=lambda r: r["createdDate"], reverse=True)}, note


def save(path):
    text = Path(path).read_text(encoding="utf-8")
    m = re.search(r"REPORT (\{.*\}) END", text, re.S)
    rep = json.loads(m.group(1) if m else text)
    for attempt in range(4):
        sync()
        snap, note = apply(load(), rep)
        ROLES.write_text(json.dumps(snap, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(run(sys.executable, "scripts/update_gigs.py").stdout.strip())
        run("git", "add", "gigs/gigs.json", "scripts/turing-roles.json", "scripts/posted-dates.json")
        run("git", "commit", "-q", "-m", f"Update Turing roles ({note})")
        if run("git", "push", "-q", "origin", "HEAD:main", check=False).returncode == 0:
            print(f"Published. Turing: {note}")
            return
    raise SystemExit("Could not publish: GitHub refused four times")


def check():
    """For the GitHub Action: fail (so GitHub sends an email) when a board has gone quiet."""
    now = dt.datetime.now(dt.timezone.utc)
    age = lambda s: (now - dt.datetime.fromisoformat(s.replace("Z", "+00:00"))).total_seconds() / 86400
    late = []
    if age(load()["captured"]) > 5:
        late.append(f"Turing roles were last read {age(load()['captured']):.0f} days ago. Open the Claude app on the PC, with Chrome signed in to Turing. They drop off the page after 14 days.")
    for board, when in json.loads((ROOT / "gigs" / "gigs.json").read_text(encoding="utf-8")).get("checked", {}).items():
        if age(when) > 2:
            late.append(f"{board} last answered {age(when):.0f} days ago.")
    for x in late:
        print(f"::error title=AI Gigs is going out of date::{x}")
    print("AI Gigs: every board is fresh" if not late else "")
    return 1 if late else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    if what == "code":
        sync()
        print(page_script(set(map(int, sys.argv[2:]))))  # ids after "code" are treated as new, for testing
    elif what == "save":
        save(sys.argv[2])
    elif what == "check":
        sys.exit(check())
    else:
        print(__doc__)
