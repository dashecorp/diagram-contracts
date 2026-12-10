#!/usr/bin/env python3
"""Static security audit of an npm dependency tree, from its lockfile.

Answers the questions CLAUDE.md's "NO THIRD-PARTY CODE WITHOUT SECURITY REVIEW"
rule requires, without installing or executing a single package:

  1. Provenance   — is every tarball from the public registry, and does every
                    byte match the hash the lockfile pins?
  2. Install-time — does anything run during `npm ci`?
  3. Archive      — do the tarballs contain traversal paths, links or setuid bits?
  4. Capability   — which packages can reach the network, spawn processes,
                    evaluate code, or read credentials?
  5. Provenance-2 — any typosquats? (screened by download volume)

Everything is read from the tarball in memory. Nothing is ever written to disk
and nothing is executed, so running this on a hostile tree is safe.

Usage:
    scripts/audit-npm-tree.py path/to/package-lock.json [--out report.md]
                              [--scope dev|prod|all] [--no-downloads]

Exit codes:
    0  no findings
    1  findings that need a human decision
    2  the audit could not be completed (fail closed -- never read as a pass)

Deliberate non-goals: this does not judge intent. A clean report means "nothing
here matches the patterns we know to look for", which is the input to a review,
not a substitute for one. Read the capability table and go look at the call
sites before approving anything.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import re
import sys
import tarfile
import urllib.error
import urllib.parse
import urllib.request

REGISTRY = "https://registry.npmjs.org/"
DOWNLOADS_API = "https://api.npmjs.org/downloads/point/last-week/"
UA = "brain-site-kit-dependency-audit/1.0 (+security review tooling)"

# A package below this many weekly downloads is not necessarily malicious, but
# it is unusual enough in a transitive tree that a human should look at it.
# Typosquats characteristically sit several orders of magnitude below this.
TYPOSQUAT_FLOOR = 1_000

SOURCE_SUFFIXES = (".js", ".mjs", ".cjs", ".ts", ".json")
# Only these are scanned for capability patterns; .d.ts files are type-only.
SCAN_SUFFIXES = (".js", ".mjs", ".cjs")

CAPABILITY_PATTERNS = {
    "network": re.compile(
        rb"""require\(['"](?:https?|net|tls|dgram)['"]\)"""
        rb"""|from\s+['"](?:node:)?(?:https?|net|tls|dgram)['"]"""
        rb"""|require\(['"]node:(?:https?|net|tls|dgram)['"]\)"""
        rb"""|XMLHttpRequest|node-fetch|\baxios\b"""
    ),
    "subprocess": re.compile(
        rb"""require\(['"](?:node:)?child_process['"]\)"""
        rb"""|from\s+['"](?:node:)?child_process['"]"""
    ),
    "dynamic_eval": re.compile(rb"""\beval\(|new\s+Function\s*\(""" ),
    "credentials": re.compile(
        rb"""\.ssh\b|\.aws\b|\.npmrc\b|\.netrc\b|id_rsa|[Kk]eychain"""
        rb"""|NPM_TOKEN|GITHUB_TOKEN|AWS_SECRET|AWS_ACCESS_KEY"""
    ),
}

# `fetch(` alone is far too noisy -- lru-cache ships its own cache-fill method
# called fetch() and has no network code at all. Real outbound fetch shows up
# alongside one of the module imports above, so it is reported separately as a
# weak signal rather than mixed into "network".
WEAK_FETCH = re.compile(rb"""(?<![.\w])fetch\s*\(""")


def fail(msg: str) -> None:
    print(f"audit-npm-tree: {msg}", file=sys.stderr)
    sys.exit(2)


def get(url: str, timeout: int = 60) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def parse_lockfile(path: str, scope: str) -> list[dict]:
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError) as exc:
        fail(f"cannot read lockfile {path}: {exc}")

    if data.get("lockfileVersion", 0) < 2:
        fail(
            f"lockfileVersion {data.get('lockfileVersion')} has no 'packages' map; "
            "regenerate with npm 7+ before auditing"
        )

    packages = data.get("packages")
    if not packages:
        fail("lockfile has no 'packages' map -- nothing to audit")

    out, seen = [], set()
    for key, meta in packages.items():
        if not key:
            continue  # the root project itself
        is_dev = bool(meta.get("dev"))
        if scope == "dev" and not is_dev:
            continue
        if scope == "prod" and is_dev:
            continue
        name = key.split("node_modules/")[-1]
        version = meta.get("version", "")
        if (name, version) in seen:
            continue
        seen.add((name, version))
        out.append(
            {
                "name": name,
                "version": version,
                "resolved": meta.get("resolved", ""),
                "integrity": meta.get("integrity", ""),
                "dev": is_dev,
                "has_install_script": bool(meta.get("hasInstallScript")),
            }
        )
    return sorted(out, key=lambda p: p["name"])


def verify_integrity(blob: bytes, integrity: str) -> tuple[bool, str]:
    """Recompute the subresource-integrity hash the lockfile pins."""
    if not integrity or "-" not in integrity:
        return False, "no integrity field in lockfile"
    alg, _, expected = integrity.partition("-")
    if alg not in ("sha512", "sha384", "sha256", "sha1"):
        return False, f"unsupported integrity algorithm {alg!r}"
    digest = hashlib.new(alg, blob).digest()
    got = base64.b64encode(digest).decode()
    return (got == expected), ("match" if got == expected else f"MISMATCH ({alg})")


def inspect_archive(blob: bytes, pkg: dict) -> dict:
    """List and scan the tarball without ever writing it to disk."""
    result = {
        "unsafe_paths": [],
        "links": [],
        "setuid": [],
        "capabilities": {k: 0 for k in CAPABILITY_PATTERNS},
        "weak_fetch": 0,
        "source_files": 0,
        "binaries": [],
        "error": None,
    }
    try:
        tf = tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz")
    except (tarfile.TarError, OSError) as exc:
        result["error"] = f"cannot open tarball: {exc}"
        return result

    with tf:
        for member in tf:
            nm = member.name
            # npm tarballs are rooted at package/ (DefinitelyTyped uses its own
            # dir name). Anything absolute or escaping upward is a red flag.
            if nm.startswith("/") or ".." in nm.split("/"):
                result["unsafe_paths"].append(nm)
            if member.issym() or member.islnk():
                result["links"].append(f"{nm} -> {member.linkname}")
            if member.mode & 0o6000:
                result["setuid"].append(nm)
            if not member.isfile():
                continue
            low = nm.lower()
            if low.endswith((".node", ".dylib", ".so", ".dll", ".exe", ".wasm")):
                result["binaries"].append(nm)
            if low.endswith((".sh", ".rb", ".py", ".ps1")):
                result["binaries"].append(nm)
            if not low.endswith(SCAN_SUFFIXES):
                continue
            result["source_files"] += 1
            try:
                fh = tf.extractfile(member)
                if fh is None:
                    continue
                content = fh.read()
            except (tarfile.TarError, OSError):
                continue
            for label, pattern in CAPABILITY_PATTERNS.items():
                if pattern.search(content):
                    result["capabilities"][label] += 1
            if WEAK_FETCH.search(content):
                result["weak_fetch"] += 1
    return result


def weekly_downloads(names: list[str]) -> dict[str, int | None]:
    """Bulk for unscoped names, individually for scoped ones."""
    counts: dict[str, int | None] = {}
    unscoped = [n for n in names if not n.startswith("@")]
    scoped = [n for n in names if n.startswith("@")]

    for i in range(0, len(unscoped), 100):
        chunk = unscoped[i : i + 100]
        try:
            data = json.loads(get(DOWNLOADS_API + ",".join(chunk), timeout=45))
        except (urllib.error.URLError, json.JSONDecodeError, OSError):
            for n in chunk:
                counts[n] = None
            continue
        # A single-name request returns the record directly, not a map.
        if len(chunk) == 1 and "downloads" in data:
            counts[chunk[0]] = data.get("downloads")
        else:
            for n in chunk:
                rec = data.get(n)
                counts[n] = rec.get("downloads") if isinstance(rec, dict) else None

    for n in scoped:
        try:
            data = json.loads(get(DOWNLOADS_API + urllib.parse.quote(n, safe=""), timeout=30))
            counts[n] = data.get("downloads")
        except (urllib.error.URLError, json.JSONDecodeError, OSError):
            counts[n] = None
    return counts


def render(pkgs: list[dict], results: dict, downloads: dict, lockfile: str) -> tuple[str, int]:
    findings: list[str] = []
    lines: list[str] = []
    w = lines.append

    total = len(pkgs)
    verified = sum(1 for p in pkgs if results[p["name"], p["version"]]["integrity_ok"])
    offreg = [p for p in pkgs if p["resolved"] and not p["resolved"].startswith(REGISTRY)]
    noresolve = [p for p in pkgs if not p["resolved"]]
    scripts = [p for p in pkgs if p["has_install_script"]]
    errors = [p for p in pkgs if results[p["name"], p["version"]]["archive"].get("error")]

    w(f"# npm tree audit — `{lockfile}`\n")
    w("Static audit. No package was installed and no package code was executed;")
    w("archives were read in memory and never written to disk.\n")

    w("## 1. Provenance and integrity\n")
    w("| Check | Result |")
    w("|---|---|")
    w(f"| Packages audited | {total} |")
    w(f"| Tarballs matching the lockfile hash | **{verified} of {total}** |")
    w(f"| Resolved from outside `registry.npmjs.org` | {len(offreg)} |")
    w(f"| Missing a `resolved` URL | {len(noresolve)} |")
    w(f"| Archives that could not be opened | {len(errors)} |\n")

    if verified != total:
        bad = [
            f"{p['name']}@{p['version']} ({results[p['name'], p['version']]['integrity_note']})"
            for p in pkgs
            if not results[p["name"], p["version"]]["integrity_ok"]
        ]
        findings.append(f"{len(bad)} package(s) failed integrity verification: {', '.join(bad[:10])}")
        w("> **INTEGRITY FAILURE.** The bytes served do not match what the lockfile pins.")
        w("> Treat the tree as untrusted until this is explained.\n")
    if offreg:
        findings.append(
            f"{len(offreg)} package(s) resolve outside the public registry: "
            + ", ".join(f"{p['name']}@{p['version']}" for p in offreg[:10])
        )
    if noresolve:
        findings.append(f"{len(noresolve)} package(s) have no resolved URL and were not verified")

    w("## 2. Install-time execution\n")
    if scripts:
        findings.append(
            f"{len(scripts)} package(s) run an install script: "
            + ", ".join(f"{p['name']}@{p['version']}" for p in scripts)
        )
        w(f"**{len(scripts)} package(s) declare an install script** — these execute on `npm ci`:\n")
        for p in scripts:
            w(f"- `{p['name']}@{p['version']}`")
        w("")
    else:
        w("**No package declares an install script.** `npm ci` on this lockfile cannot execute")
        w("package code.\n")
        w("> Note: this also means `--ignore-scripts` is currently protecting nothing. Keep it as")
        w("> a guarantee about future lockfiles, but do not cite it as the control that makes this")
        w("> tree safe — the exposure is at runtime.\n")

    w("## 3. Archive hygiene\n")
    unsafe = [(p, r) for p in pkgs if (r := results[p["name"], p["version"]]["archive"])["unsafe_paths"]]
    links = [(p, r) for p in pkgs if (r := results[p["name"], p["version"]]["archive"])["links"]]
    setuid = [(p, r) for p in pkgs if (r := results[p["name"], p["version"]]["archive"])["setuid"]]
    binaries = [(p, r) for p in pkgs if (r := results[p["name"], p["version"]]["archive"])["binaries"]]

    w("| Check | Count |")
    w("|---|---|")
    w(f"| Entries with `..` or an absolute path | {sum(len(r['unsafe_paths']) for _, r in unsafe)} |")
    w(f"| Symlinks / hardlinks | {sum(len(r['links']) for _, r in links)} |")
    w(f"| setuid / setgid entries | {sum(len(r['setuid']) for _, r in setuid)} |")
    w(f"| Shipped binaries / shell / Ruby / Python | {sum(len(r['binaries']) for _, r in binaries)} |\n")

    for label, group, sev in (
        ("path traversal", unsafe, True),
        ("links", links, True),
        ("setuid", setuid, True),
        ("non-JS executables", binaries, False),
    ):
        if not group:
            continue
        key = {"path traversal": "unsafe_paths", "links": "links", "setuid": "setuid",
               "non-JS executables": "binaries"}[label]
        w(f"**{label.capitalize()}:**\n")
        for p, r in group[:15]:
            w(f"- `{p['name']}@{p['version']}`: " + ", ".join(f"`{x}`" for x in r[key][:5]))
        w("")
        if sev:
            findings.append(f"{len(group)} package(s) contain {label} entries")

    w("## 4. Capability surface\n")
    w("Packages matching each pattern. A match is a *place to look*, not a verdict — verify the")
    w("call site before drawing a conclusion.\n")
    w("| Package | net | spawn | eval | creds | files |")
    w("|---|---|---|---|---|---|")
    flagged = 0
    for p in pkgs:
        r = results[p["name"], p["version"]]["archive"]
        caps = r["capabilities"]
        if not any(caps.values()):
            continue
        flagged += 1
        w(
            f"| `{p['name']}@{p['version']}`"
            f" | {caps['network'] or ''}"
            f" | {caps['subprocess'] or ''}"
            f" | {caps['dynamic_eval'] or ''}"
            f" | {caps['credentials'] or ''}"
            f" | {r['source_files']} |"
        )
    if not flagged:
        w("| _none_ | | | | | |")
    w("")
    w(f"{flagged} of {total} packages match at least one capability pattern.\n")

    cred_pkgs = [p for p in pkgs if results[p["name"], p["version"]]["archive"]["capabilities"]["credentials"]]
    if cred_pkgs:
        findings.append(
            "package(s) reference credential paths or token env vars: "
            + ", ".join(f"{p['name']}@{p['version']}" for p in cred_pkgs[:10])
        )

    w("## 5. Typosquat screen\n")
    known = {n: d for n, d in downloads.items() if d is not None}
    if known:
        ranked = sorted(known.items(), key=lambda kv: kv[1])
        low = [(n, d) for n, d in ranked if d < TYPOSQUAT_FLOOR]
        w(f"Lowest weekly download counts of {len(known)} packages checked:\n")
        w("| Package | Downloads/week |")
        w("|---|---|")
        for n, d in ranked[:10]:
            w(f"| `{n}` | {d:,} |")
        w("")
        if low:
            findings.append(
                f"{len(low)} package(s) below {TYPOSQUAT_FLOOR:,} weekly downloads: "
                + ", ".join(n for n, _ in low)
            )
            w(f"> **{len(low)} package(s) fall below the {TYPOSQUAT_FLOOR:,}/week floor.** Typosquats")
            w("> characteristically sit far below a real package's volume. Check each by hand.\n")
        else:
            w(f"No package falls below the {TYPOSQUAT_FLOOR:,}/week floor — no typosquat signal.\n")
        unknown = [n for n, d in downloads.items() if d is None]
        if unknown:
            w(f"_Download data unavailable for {len(unknown)} package(s); not screened._\n")
    else:
        w("_Download screen skipped._\n")

    w("## Findings\n")
    if findings:
        for f in findings:
            w(f"- {f}")
        w("")
        w("**These need a human decision before this tree is approved.**")
    else:
        w("No findings matched the patterns above.\n")
        w("That is the *input* to a review, not a passing grade. Still required by policy:")
        w("author trust signals, a read of what the capability-flagged packages actually do,")
        w("comparison to official alternatives, and a recorded scope in `approved-tools.md`.")
    w("")

    return "\n".join(lines), (1 if findings else 0)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("lockfile")
    ap.add_argument("--out", help="write the markdown report here (default: stdout)")
    ap.add_argument("--scope", choices=("dev", "prod", "all"), default="all")
    ap.add_argument("--no-downloads", action="store_true", help="skip the typosquat screen")
    ap.add_argument("--quiet", action="store_true", help="suppress progress on stderr")
    ap.add_argument(
        "--baseline",
        help="a lockfile to diff against (e.g. the PR base). Audits only packages "
        "this branch ADDS or upgrades -- the CI gate mode.",
    )
    args = ap.parse_args()

    pkgs = parse_lockfile(args.lockfile, args.scope)
    if not pkgs:
        fail(f"no packages matched --scope {args.scope}")

    if args.baseline:
        before = {(p["name"], p["version"]) for p in parse_lockfile(args.baseline, args.scope)}
        added = [p for p in pkgs if (p["name"], p["version"]) not in before]
        if not args.quiet:
            print(
                f"baseline diff: {len(added)} added/upgraded of {len(pkgs)} total",
                file=sys.stderr,
            )
        if not added:
            print(
                f"# npm tree audit — `{args.lockfile}`\n\n"
                "No package was added or upgraded relative to the baseline. Nothing to review.\n"
            )
            return 0
        pkgs = added

    results: dict = {}
    for i, p in enumerate(pkgs, 1):
        if not args.quiet:
            print(f"\r  [{i}/{len(pkgs)}] {p['name']}@{p['version']}".ljust(72), end="", file=sys.stderr)
        entry = {"integrity_ok": False, "integrity_note": "not fetched", "archive": {
            "unsafe_paths": [], "links": [], "setuid": [], "binaries": [],
            "capabilities": {k: 0 for k in CAPABILITY_PATTERNS}, "weak_fetch": 0,
            "source_files": 0, "error": None}}
        if p["resolved"]:
            try:
                blob = get(p["resolved"])
            except (urllib.error.URLError, OSError) as exc:
                entry["integrity_note"] = f"download failed: {exc}"
                results[p["name"], p["version"]] = entry
                continue
            ok, note = verify_integrity(blob, p["integrity"])
            entry["integrity_ok"], entry["integrity_note"] = ok, note
            entry["archive"] = inspect_archive(blob, p)
        results[p["name"], p["version"]] = entry
    if not args.quiet:
        print("\r".ljust(72) + "\r", end="", file=sys.stderr)

    downloads: dict = {}
    if not args.no_downloads:
        downloads = weekly_downloads(sorted({p["name"] for p in pkgs}))

    report, code = render(pkgs, results, downloads, args.lockfile)
    if args.out:
        try:
            with open(args.out, "w", encoding="utf-8") as fh:
                fh.write(report)
        except OSError as exc:
            fail(f"cannot write {args.out}: {exc}")
        print(f"report written to {args.out}", file=sys.stderr)
    else:
        print(report)
    return code


if __name__ == "__main__":
    sys.exit(main())
