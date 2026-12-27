// GET /gigs/live: the AI Gigs list as last refreshed, straight from the repository.
// The refresh saves a new list through the day without republishing the whole site each time
// (Cloudflare allows about 500 publishes a month), so this is fresher than /gigs/gigs.json.
// X-Gigs-Source says which copy was sent: "latest", or "published" and why the newest wasn't available.
const LATEST = "https://raw.githubusercontent.com/Xolve-it/xolve-it.github.io/main/gigs/gigs.json";

export async function onRequest({ request, env }) {
  let why = "";
  // the minute in the address makes Cloudflare keep a copy for at most two minutes
  const slot = Math.floor(Date.now() / 120000);
  try {
    const r = await fetch(`${LATEST}?t=${slot}`, { headers: { "User-Agent": "xolve-gigs/1.0" }, cf: { cacheTtlByStatus: { "200-299": 120, "300-599": 0 } } });
    if (r.ok) {
      return new Response(r.body, {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60", "X-Robots-Tag": "noindex", "X-Gigs-Source": "latest" },
      });
    }
    why = String(r.status);
  } catch (e) { why = "unreachable"; }
  const copy = await env.ASSETS.fetch(new URL("/gigs/gigs.json", request.url));
  const out = new Response(copy.body, copy);
  out.headers.set("X-Gigs-Source", `published (${why})`);
  return out;
}
