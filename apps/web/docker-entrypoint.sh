#!/bin/sh
# Writes the public settings of this environment into the page, then serves the site.
# The image is built once and works everywhere, because no address is built into it.
# The settings stand in index.html itself: as a file of their own they can fail to load while the page loads,
# and the website then looks as if it was never set up. env.js stays for the health check.
set -e
node -e '
const { readFileSync, writeFileSync } = require("fs");
const keys = ["VITE_API_URL", "VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY"];
const env = Object.fromEntries(keys.map((key) => [key, process.env[key] || ""]));
// A "<" in a value must not be able to end the script tag.
const script = "window.__OWNSTREAM_ENV__ = " + JSON.stringify(env).replace(/</g, "\\u003c") + ";";
writeFileSync("/app/dist/env.js", script + "\n");
// The second form is there after a restart of the same container.
const tag = /<script src="\/env\.js"><\/script>|<script>window\.__OWNSTREAM_ENV__ = .*?<\/script>/;
const page = readFileSync("/app/dist/index.html", "utf8");
if (!tag.test(page)) throw new Error("index.html has no place for the settings");
writeFileSync("/app/dist/index.html", page.replace(tag, () => "<script>" + script + "</script>"));
'
exec serve --no-clipboard --config serve.json -l "${PORT:-4173}" /app/dist
