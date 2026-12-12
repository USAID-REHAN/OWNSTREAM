#!/bin/sh
# Writes the public settings of this environment into env.js, then serves the site.
# The image is built once and works everywhere, because no address is built into it.
set -e
node -e '
const keys = ["VITE_API_URL", "VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY"];
const env = Object.fromEntries(keys.map((key) => [key, process.env[key] || ""]));
require("fs").writeFileSync("/app/dist/env.js", "window.__OWNSTREAM_ENV__ = " + JSON.stringify(env) + ";\n");
'
exec serve --no-clipboard --config serve.json -l "${PORT:-4173}" /app/dist
