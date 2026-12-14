// The GitHub Pages copy forwards to the Cloudflare address, where Xolve Ops is allowed to reach the server.
if (location.hostname === "xolve-it.github.io") location.replace("https://xolve-it.pages.dev" + location.pathname + location.hash);
