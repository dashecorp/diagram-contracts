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
NATIVE_BUNDLE = ("SQLitePCLRaw.bundle_e_sqlite3", "2.1.14")


PROJECT_SNAPSHOT = "https://github.com/dashecorp/diagram-contracts/blob/22c4ba0ae4223a025043d222eadb281c64775545/"


def git(mirror, *args):
    """Run git in the mirror clone; git's own error output is never shown, the caller names the failure."""
    return subprocess.check_output(
        ["git", "--no-replace-objects", "-C", str(mirror), *args],
        encoding="utf-8",
        stderr=subprocess.DEVNULL,
    )


def git_file(mirror, revision, path):
    try:
        return git(mirror, "show", f"{revision}:{path}")
    except subprocess.CalledProcessError:
        pass
    try:
        git(mirror, "cat-file", "-e", f"{revision}^{{commit}}")
    except subprocess.CalledProcessError:
        raise ValueError(
            f"the pinned commit {revision} is not in the engineering mirror clone. Clone the mirror again "
            "(the commit may be newer than the clone), or fix the revision in brain/references.json"
        ) from None
    raise ValueError(f"the engineering mirror has no {path} at pinned revision {revision}") from None


def check_current_release(root, mirror):
    """Compare the declared revision to the latest release on the public mirror."""
    references = json.loads((root / "brain/references.json").read_text(encoding="utf-8"))
    revision = declared(references, "shared-engineering-brain")["revision"]
    # The published mirror's changelog names the release at HEAD. Use the tag rather
    # than sorting tags by date, since more than one release can share a date.
    changelog = git_file(mirror, "HEAD", "CHANGELOG.md")
    release = changelog.split("\n## Release\n", 1)
    if len(release) != 2:
        raise ValueError("the engineering mirror changelog has no release section")
    tag = re.search(r"^- Tag: (release-\d{8}-[a-f0-9]{12})$", release[1], re.MULTILINE)
    if not tag:
        raise ValueError("the engineering mirror changelog does not name a release tag")
    try:
        latest = git(mirror, "rev-parse", "--verify", f"refs/tags/{tag[1]}^{{commit}}").strip()
    except subprocess.CalledProcessError:
        raise ValueError(
            f"the engineering mirror changelog names the release tag {tag[1]}, but the clone has no such tag"
        ) from None
    if revision != latest:
        raise ValueError(
            f"brain/references.json: the engineering reference pins {revision}, but the latest release "
            f"{tag[1]} points to {latest}. The pin is behind the release, not broken: move the revision in "
            "brain/references.json and the shared review links in brain/README.md to the release commit"
        )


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


def declared(references, alias):
    """The alias's declaration in brain/references.json, or a named error."""
    target = references.get(alias) if isinstance(references, dict) else None
    if not isinstance(target, dict):
        raise ValueError(
            f"brain/references.json declares no alias {alias!r}; declare it with its repository and revision, "
            "or fix the alias in the reference"
        )
    missing = [key for key in ("repository", "revision") if not isinstance(target.get(key), str)]
    if missing:
        raise ValueError(f"brain/references.json: the alias {alias!r} declares no {' or '.join(missing)}")
    return target


def shared_record(mirror, references, reference):
    if ":" not in reference:
        raise ValueError("a shared reference has the form <alias>:<record id>")
    alias, record_id = reference.split(":", 1)
    target = declared(references, alias)
    revision = target["revision"]
    if target["repository"] != REPOSITORY or not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("expected the public engineering mirror at a full commit ID")
    target_brain = json.loads(git_file(mirror, revision, "brain.json"))
    if not isinstance(target_brain, dict) or target_brain.get("id") != alias:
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


def resolve(mirror, references, record_name, reference):
    """Resolve one shared reference; an error names the record file, the reference and the pinned revision."""
    try:
        return shared_record(mirror, references, reference)
    except (ValueError, OSError) as error:
        target = references.get(reference.split(":", 1)[0]) if isinstance(references, dict) else None
        pinned = target.get("revision") if isinstance(target, dict) else None
        where = f"at pinned revision {pinned}" if isinstance(pinned, str) else "with no pinned revision"
        raise ValueError(f"{record_name}: {reference} {where}: {error}") from error


def check_citation(record_name, record, reference, remote, revision):
    """The record quotes the pinned review's date and summary; say which half differs and why."""
    observed, summary = field(remote, "observed_on"), field(remote, "summary")
    citation = f"The shared review recorded this on {observed}:\n\n> {summary}"
    if citation in record:
        return
    cited = re.search(r"The shared review recorded this on (\d{4}-\d{2}-\d{2}):", record)
    where = f"{record_name}: {reference} at pinned revision {revision}"
    if cited and cited[1] > observed:
        raise ValueError(
            f"{where}: the record cites the review as of {cited[1]}, but the pinned revision has it as of "
            f"{observed}. The pinned revision is older than the record's citation: move the pin in "
            "brain/references.json forward, or cite the pinned review"
        )
    if cited and cited[1] < observed:
        raise ValueError(
            f"{where}: the record cites the review as of {cited[1]}, but the pinned revision has it as of "
            f"{observed}. The record's citation is older than the pin: update the citation to the pinned review"
        )
    raise ValueError(f"{where}: project citation differs from pinned review; quote its summary exactly: {summary}")


def check(root, mirror):
    brain = root / "brain"
    records = brain / "records"
    sqlite_record = records / "sqlite-pins.md"
    sqlite_name = "brain/records/sqlite-pins.md"
    record = sqlite_record.read_text(encoding="utf-8")
    references = json.loads((brain / "references.json").read_text(encoding="utf-8"))
    try:
        sqlite_reference = field(record, "shared_reference")
    except ValueError as error:
        raise ValueError(f"{sqlite_name}: {error}") from error
    remote, revision, path = resolve(mirror, references, sqlite_name, sqlite_reference)
    for candidate in sorted(records.rglob("*")):
        if candidate == sqlite_record or candidate.suffix.lower() != ".md" or not candidate.is_file():
            continue
        name = candidate.relative_to(root).as_posix()
        try:
            reference = field(candidate.read_text(encoding="utf-8"), "shared_reference", required=False)
        except (ValueError, OSError) as error:
            raise ValueError(f"{name}: {error}") from error
        if reference is not None:
            resolve(mirror, references, name, reference)

    title = field(remote, "title")
    package, version = title.split()
    pins = {item.get("Include"): item.get("Version") for item in
            ET.parse(root / PROJECT).iter("PackageReference")}
    if pins.get(package) != version or pins.get(NATIVE_BUNDLE[0]) != NATIVE_BUNDLE[1]:
        raise ValueError(
            f"{PROJECT}: project package pins differ from the documented decision in {sqlite_name} "
            f"({sqlite_reference}): expected {package} {version} and {' '.join(NATIVE_BUNDLE)}, found "
            f"{package} {pins.get(package)} and {NATIVE_BUNDLE[0]} {pins.get(NATIVE_BUNDLE[0])}"
        )
    check_citation(sqlite_name, record, sqlite_reference, remote, revision)
    map_line = f"- [{field(record, 'title')}](records/sqlite-pins.md) — {field(record, 'status')}"
    if map_line not in (brain / "MAP.md").read_text(encoding="utf-8").splitlines():
        raise ValueError(f"brain/MAP.md: project map does not link the current record {sqlite_name}; expected the line: {map_line}")
    source = brain / "sources/library-commons.md"
    sources = json.loads(field(record, "sources"))
    if [source["path"] for source in sources] != ["../sources/library-commons.md"]:
        raise ValueError(f"{sqlite_name}: project record declares an unexpected local source; expected only ../sources/library-commons.md")
    if "[project declaration](../sources/library-commons.md)" not in record:
        raise ValueError(f"{sqlite_name}: project source link is broken; expected a link to ../sources/library-commons.md")
    if f"](../../{PROJECT})" not in source.read_text(encoding="utf-8"):
        raise ValueError(f"brain/sources/library-commons.md: project source link is broken; expected a link to ../../{PROJECT}")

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
        if f"]({url})" in diagram:
            continue
        if node == "review":
            linked = sorted(set(re.findall(re.escape(f"{REPOSITORY}/blob/") + r"([a-f0-9]{40})/" + re.escape(path), diagram)))
            if linked:
                raise ValueError(
                    f"brain/README.md: the shared review link for {sqlite_reference} points to revision "
                    f"{', '.join(linked)}, but brain/references.json pins {revision}. Move both review links "
                    f"(the diagram's click target and the reader link) to {review_url}"
                )
        raise ValueError(f"brain/README.md: evidence diagram is missing the reader link to the {node} ({url})")
    blocks = re.findall(r"^`{3}mermaid\n(.*?)\n`{3}$", diagram, re.MULTILINE | re.DOTALL)
    if blocks != ["\n".join(expected)]:
        if len(blocks) != 1:
            raise ValueError(f"brain/README.md: expected one evidence diagram, found {len(blocks)} Mermaid blocks")
        actual = blocks[0].split("\n")
        line = next((i for i, (a, b) in enumerate(zip(actual, expected)) if a != b), min(len(actual), len(expected)))
        found = actual[line] if line < len(actual) else "(end of diagram)"
        wanted = expected[line] if line < len(expected) else "(end of diagram)"
        raise ValueError(
            f"brain/README.md: evidence diagram differs from declared references at diagram line {line + 1}: "
            f"found {found.strip()!r}, expected {wanted.strip()!r}"
        )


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
