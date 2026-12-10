"""Check project records' pinned shared references and the SQLite evidence diagram."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import xml.etree.ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
PROJECT = "apps/dotnet/src/Library.Commons/Library.Commons.csproj"
REPOSITORY = "https://github.com/dashecorp/shared-engineering-brain"


PROJECT_SNAPSHOT = "https://github.com/dashecorp/diagram-contracts/blob/22c4ba0ae4223a025043d222eadb281c64775545/"


def git_file(mirror, revision, path):
    return subprocess.check_output(
        ["git", "--no-replace-objects", "-C", str(mirror), "show", f"{revision}:{path}"],
        encoding="utf-8",
    )


def check_current_release(root, mirror):
    """Compare the declared revision to the latest release on the public mirror."""
    references = json.loads((root / "brain/references.json").read_text(encoding="utf-8"))
    revision = references["shared-engineering-brain"]["revision"]
    # The published mirror's changelog names the release at HEAD. Use the tag rather
    # than sorting tags by date, since more than one release can share a date.
    changelog = git_file(mirror, "HEAD", "CHANGELOG.md")
    release = changelog.split("\n## Release\n", 1)
    if len(release) != 2:
        raise ValueError("the engineering mirror changelog has no release section")
    tag = re.search(r"^- Tag: (release-\d{8}-[a-f0-9]{12})$", release[1], re.MULTILINE)
    if not tag:
        raise ValueError("the engineering mirror changelog does not name a release tag")
    latest = subprocess.check_output(
        ["git", "--no-replace-objects", "-C", str(mirror), "rev-parse", "--verify", f"refs/tags/{tag[1]}^{{commit}}"],
        encoding="utf-8",
    ).strip()
    if revision != latest:
        raise ValueError(f"engineering reference pins {revision}, but {tag[1]} points to {latest}")


def field(record, key, *, required=True):
    lines = record.splitlines()
    if not lines or lines[0] != "---":
        raise ValueError("missing frontmatter")
    prefix = key + ":"
    values = [line[len(prefix):].strip() for line in lines[1:lines.index("---", 1)] if line.startswith(prefix)]
    if not values and not required:
        return None
    if len(values) != 1:
        raise ValueError(f"expected exactly one {key} field")
    return json.loads(values[0]) if values[0].startswith('"') else values[0]


def shared_record(mirror, references, reference):
    alias, record_id = reference.split(":", 1)
    target = references[alias]
    revision = target["revision"]
    if target["repository"] != REPOSITORY or not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("expected the public engineering mirror at a full commit ID")
    if json.loads(git_file(mirror, revision, "brain.json"))["id"] != alias:
        raise ValueError("target brain ID differs from declaration")
    if not re.fullmatch(r"[a-z0-9_-]+(?:/[a-z0-9_.-]+)+", record_id) or ".." in record_id:
        raise ValueError("invalid shared record ID")
    path = f"records/{record_id}.md"
    entries = git_file(mirror, revision, "MAP.md").splitlines()
    # The mirror's map is the Brain Standard's ("- [title](records/<id>.md) — status") since release
    # release-20261210-592d8c7cb4bf; earlier releases list "- records/<id>.md · title".
    standard = re.compile(r"- \[.*\]\(" + re.escape(path) + r"\) — \S")
    mapped = [line for line in entries if line.startswith(f"- {path} · ") or standard.match(line)]
    if len(mapped) != 1:
        raise ValueError("shared record missing or ambiguous in pinned map")
    remote = git_file(mirror, revision, path)
    if field(remote, "id") != record_id:
        raise ValueError("shared record frontmatter ID differs from reference")
    return remote, revision, path


def check(root, mirror):
    brain = root / "brain"
    records = brain / "records"
    sqlite_record = records / "sqlite-pins.md"
    record = sqlite_record.read_text(encoding="utf-8")
    references = json.loads((brain / "references.json").read_text(encoding="utf-8"))
    remote, revision, path = shared_record(mirror, references, field(record, "shared_reference"))
    for candidate in sorted(records.rglob("*")):
        if candidate == sqlite_record or candidate.suffix.lower() != ".md" or not candidate.is_file():
            continue
        try:
            reference = field(candidate.read_text(encoding="utf-8"), "shared_reference", required=False)
            if reference is not None:
                shared_record(mirror, references, reference)
        except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
            raise ValueError(f"{candidate.relative_to(brain)}: {error}") from error

    title = field(remote, "title")
    package, version = title.split()
    pins = {item.get("Include"): item.get("Version") for item in
            ET.parse(root / PROJECT).iter("PackageReference")}
    if pins.get(package) != version or pins.get("SQLitePCLRaw.bundle_e_sqlite3") != "2.1.14":
        raise ValueError("project package pins differ from the documented decision")
    citation = f"The shared review recorded this on {field(remote, 'observed_on')}:\n\n> {field(remote, 'summary')}"
    if citation not in record:
        raise ValueError("project citation differs from pinned review")
    map_line = f"- [{field(record, 'title')}](records/sqlite-pins.md) — {field(record, 'status')}"
    if map_line not in (brain / "MAP.md").read_text(encoding="utf-8").splitlines():
        raise ValueError("project map does not link the current record")
    source = brain / "sources/library-commons.md"
    sources = json.loads(field(record, "sources"))
    if [source["path"] for source in sources] != ["../sources/library-commons.md"]:
        raise ValueError("project record declares an unexpected local source")
    if "[project declaration](../sources/library-commons.md)" not in record or f"](../../{PROJECT})" not in source.read_text(encoding="utf-8"):
        raise ValueError("project source link is broken")

    diagram = (brain / "README.md").read_text(encoding="utf-8")
    review_url = f"{REPOSITORY}/blob/{revision}/{path}"
    destinations = {
        "decision": "records/sqlite-pins.md",
        "declaration": f"../{PROJECT}",
        "review": review_url,
    }
    expected = [
        "flowchart TD",
        '    decision["Project decision: SQLite pins"]',
        '    declaration["Library.Commons.csproj"]',
        f'    review["Shared review: {title}"]',
        "    decision -->|declares versions in| declaration",
        "    decision -->|cites dated evidence from| review",
    ]
    for node, url in destinations.items():
        # GitHub renders Mermaid in an iframe. Its base URL cannot resolve repository paths.
        if node == "decision":
            graph_url = PROJECT_SNAPSHOT + "brain/" + url
        elif node == "declaration":
            graph_url = PROJECT_SNAPSHOT + PROJECT
        else:
            graph_url = url
        expected.append(f'    click {node} href "{graph_url}" _blank')
        if f"]({url})" not in diagram:
            raise ValueError("evidence diagram is missing a reader link")
    blocks = re.findall(r"^`{3}mermaid\n(.*?)\n`{3}$", diagram, re.MULTILINE | re.DOTALL)
    if blocks != ["\n".join(expected)]:
        raise ValueError("evidence diagram differs from declared references")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mirror", type=Path)
    parser.add_argument("--require-current-release", action="store_true")
    args = parser.parse_args()
    try:
        check(ROOT, args.mirror)
        if args.require_current_release:
            check_current_release(ROOT, args.mirror)
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Project brain check failed: {error}\n")
