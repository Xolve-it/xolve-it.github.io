"""Refresh AI Gigs from this computer and publish the result.

A bonus on top of the GitHub Action, which refreshes every platform by itself:
micro1 refuses some of GitHub's machines, so a run from here keeps it fresher. The Windows scheduled task "Xolve AI Gigs refresh"
runs this script from a dedicated copy of the site
(Documents\\Cl C\\xolve-gigs-refresh; not under AppData, which the Claude
app's packaged processes see redirected): it syncs that copy with GitHub, runs
update_gigs.py for every platform, and pushes gigs/gigs.json if anything changed.
New Turing referral links come from the Chrome add-on's report (see turing.py).
Cloudflare Pages then republishes the site.

The copy is reset to GitHub's main branch on every run, so the script refuses to
run anywhere without the .gigs-bot marker file (never in a working checkout).
A log is kept next to the copy in refresh.log.
"""
import datetime as dt
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOG = ROOT.parent / "refresh.log"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
FILES = ["gigs/gigs.json", "scripts/posted-dates.json", "scripts/turing-links.json"]
REPORT = Path.home() / "Downloads" / "xolve-turing" / "report.json"


def log(msg):
    line = f"{dt.datetime.now():%Y-%m-%d %H:%M:%S}  {msg}"
    try:
        old = LOG.read_text(encoding="utf-8").splitlines()[-400:] if LOG.exists() else []
        LOG.write_text("\n".join(old + [line]) + "\n", encoding="utf-8")
    except OSError:
        pass


def run(*args, check=True):
    r = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW)
    if check and r.returncode:
        raise RuntimeError(f"{' '.join(args[:3])} failed: {(r.stderr or r.stdout).strip()[-400:]}")
    return r


def main():
    if not (ROOT / ".gigs-bot").exists():
        log(f"refused: {ROOT} is not the gigs bot copy (no .gigs-bot file)")
        return 2
    # The office connection (VPN over a phone hotspot) drops out for a minute or two at a time,
    # or longer, so keep trying for ~25 minutes (Windows stops the task at 30).
    waits = [0, 60, 120, 180, 240, 300, 300, 300]
    for attempt, wait in enumerate(waits, start=1):
        if wait:
            time.sleep(wait)
        try:
            run("git", "fetch", "-q", "origin", "main")
            run("git", "reset", "-q", "--hard", "origin/main")
            taken = REPORT.stat().st_mtime if REPORT.exists() else None
            links = run(sys.executable, "-c", "import sys; sys.path.insert(0, 'scripts'); import turing; print(turing.take_links())").stdout.strip()
            out = "\n".join(x for x in (run(sys.executable, "scripts/update_gigs.py").stdout.strip(), links) if x)
            run("git", "add", *FILES)
            if run("git", "diff", "--cached", "--quiet", check=False).returncode == 0:
                log(f"no change. {out.splitlines()[0] if out else ''}")
                return 0
            run("git", "commit", "-q", "-m", "Update AI gigs (all platforms, local refresh)")  # a full publish, unlike GitHub's in-between ones
            push = run("git", "push", "-q", "origin", "HEAD:main", check=False)
            if push.returncode == 0:
                if taken and REPORT.exists() and REPORT.stat().st_mtime == taken:  # published, so done with it
                    REPORT.unlink()
                log(f"published. {' | '.join(out.splitlines())}")
                return 0
            log(f"push rejected (attempt {attempt}), retrying: {push.stderr.strip()[-200:]}")
        except Exception as e:  # keep going on the next attempt / next scheduled run
            log(f"error (attempt {attempt}): {e}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
