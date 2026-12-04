#!/usr/bin/env python3
"""Build the PUBLIC, sanitized registry (src/registry.json) from the container's
00-schematics-and-audit/APPS-REGISTRY.json. Metadata only: no paths, no file
contents, no PII. AGNG2/quarantined entries are pointer-only (name+group+flag).
Personal/sensitive app names are masked as private-app-NN."""
import json, os, re, sys, hashlib, datetime
HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
SRC = os.environ.get("APPS_REGISTRY") or os.path.join(os.path.dirname(APP), "00-schematics-and-audit", "APPS-REGISTRY.json")
OUT = os.path.join(APP, "src", "registry.json")
SENSITIVE = re.compile(r"court|parent|disab|mental|family|personally|hearing|money|deal-with|boundar|frankie|obsidian|journal|contact|edgareduardo|penpal|fotos|gallery|voice-memo|voice-transcript|archives-|grants|scholar|interview|applications$", re.I)
if not os.path.exists(SRC):
    print(f"build-registry: source not found ({SRC}); keeping existing src/registry.json (authoritative bundle unchanged)"); sys.exit(0)
reg = json.load(open(SRC, encoding="utf-8"))
apps, n_priv = [], 0
for a in reg["apps"]:
    name = a["name"]; q = bool(a.get("quarantine")) or name.lower().startswith(("agng", "icloud-agng", "mistral-agng"))
    hosts = sorted(k for k in (a.get("paths") or {}).keys())
    e = {"group": a.get("group", ""), "hosts": hosts}
    if q:
        e.update(slug=re.sub(r"[^a-z0-9-]+", "-", name.lower()).strip("-"), title=name, role="AGNG2 — QUARANTINED, pointer-only (no content mirrored)", quarantined=True)
    elif SENSITIVE.search(name):
        n_priv += 1
        e.update(slug=f"private-app-{n_priv:02d}", title=f"Private app {n_priv:02d}", role="Private (title hidden on public site)", private=True)
    else:
        e.update(slug=re.sub(r"[^a-z0-9-]+", "-", name.lower()).strip("-"), title=name, role=(a.get("role") or "")[:140])
        g = a.get("git") or {}
        if (g.get("remote") or "").startswith("https://github.com/de0la0cruz/"):
            e["repo"] = g["remote"].split("github.com/")[1].replace(".git", ""); e["head"] = str(g.get("head", ""))[:40]
    apps.append(e)
seen = set()
for e in apps:
    s = e["slug"]; i = 2
    while e["slug"] in seen: e["slug"] = f"{s}-{i}"; i += 1
    seen.add(e["slug"])
out = {"schema": "edgardaiappswebsite/registry@1", "built": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
       "source_sha256": hashlib.sha256(open(SRC, "rb").read()).hexdigest()[:16], "count": len(apps),
       "pointerLinks": 173, "apps": apps}
json.dump(out, open(OUT, "w"), indent=1)
print(f"registry.json: {len(apps)} apps ({sum(1 for a in apps if a.get('quarantined'))} quarantined, {n_priv} private) -> {OUT}")
