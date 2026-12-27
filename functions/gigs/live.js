// GET /gigs/live: the AI Gigs list as last refreshed, straight from the repository.
// The refresh saves a new list through the day without republishing the whole site each time
// (Cloudflare allows about 500 publishes a month), so this is fresher than /gigs/gigs.json.
const LATEST = "https://raw.githubusercontent.com/Xolve-it/xolve-it.github.io/main/gigs/gigs.json";

export async function onRequestGet({ request, env }) {
  try {
    const r = await fetch(LATEST, { cf: { cacheTtl: 120, cacheEverything: true } });
    if (r.ok) {
      return new Response(r.body, {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60", "X-Robots-Tag": "noindex" },
      });
    }
  } catch (e) { /* fall through to the published copy */ }
  return env.ASSETS.fetch(new URL("/gigs/gigs.json", request.url));
}
