#!/usr/bin/env python3
"""Bundle Fotos's Heartbeat Monitor screen (monitor/site/, copied verbatim, hashes in its SHA256SUMS)
into src/monitor-site.json so the Worker can serve it at /monitor. Verifies SHA256SUMS first."""
import hashlib, json, os, sys
APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(APP, "monitor", "site"); OUT = os.path.join(APP, "src", "monitor-site.json")
files = {}
for line in open(os.path.join(SITE, "SHA256SUMS"), encoding="utf-8"):
    if not line.strip(): continue
    want, name = line.split(None, 1); name = name.strip().lstrip("*")
    data = open(os.path.join(SITE, name), "rb").read()
    if hashlib.sha256(data).hexdigest() != want: sys.exit(f"build-monitor: hash mismatch for {name}")
    files[name] = data.decode("utf-8")
need = {"index.html", "app.js", "styles.css", "agents.json", "beats.json", "registry.json"}
if not need <= set(files): sys.exit(f"build-monitor: missing {sorted(need - set(files))}")
json.dump({"schema": "edgardaiappswebsite/monitor-site@1", "sums_sha256": hashlib.sha256(open(os.path.join(SITE, "SHA256SUMS"), "rb").read()).hexdigest(), "files": files}, open(OUT, "w"), indent=1)
print(f"monitor-site.json: {len(files)} files -> {OUT}")
