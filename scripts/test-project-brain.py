"""Regression controls against a local copy of the real project and pinned evidence."""
import json
import re
import runpy
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

checker = runpy.run_path(str(Path(__file__).with_name("check-brain.py")))
check = checker["check"]
check_current_release = checker["check_current_release"]
mirror = Path(sys.argv.pop(1)).resolve()


class ProjectBrainTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        shutil.copytree(checker["ROOT"] / "brain", self.root / "brain")
        project = Path(checker["PROJECT"])
        (self.root / project.parent).mkdir(parents=True)
        shutil.copyfile(checker["ROOT"] / project, self.root / project)

    def test_pinned_release(self):
        check(self.root, mirror)

    def test_release_drift(self):
        release_tag = "release-20261209-0123456789ab"
        revision = "a" * 40
        references = self.root / "brain/references.json"
        declaration = {"repository": checker["REPOSITORY"], "revision": revision}
        references.write_text(json.dumps({"shared-engineering-brain": declaration}), encoding="utf-8")
        changelog = f"# History\n\n## Release\n\n- Tag: {release_tag}\n"
        with patch.dict(check_current_release.__globals__, git_file=lambda *_: changelog):
            with patch.object(checker["subprocess"], "check_output", return_value=revision + "\n") as resolve_tag:
                check_current_release(self.root, mirror)
                self.assertEqual(resolve_tag.call_args.args[0][-1], f"refs/tags/{release_tag}^{{commit}}")
            with patch.object(checker["subprocess"], "check_output", return_value="b" * 40 + "\n"):
                with self.assertRaisesRegex(ValueError, "engineering reference pins"):
                    check_current_release(self.root, mirror)

    def test_map_entry_with_wrong_record_id(self):
        read = checker["git_file"]

        def mismatched_id(repo, revision, path):
            data = read(repo, revision, path)
            if path.startswith("records/"):
                return data.replace("\nid: ", "\nid: wrong-", 1)
            return data

        with patch.dict(check.__globals__, git_file=mismatched_id):
            with self.assertRaisesRegex(ValueError, "frontmatter ID"):
                check(self.root, mirror)

    def test_missing_shared_record(self):
        p = self.root / "brain/records/sqlite-pins.md"
        p.write_text(p.read_text(encoding="utf-8").replace("nuget/microsoft.data.sqlite", "nuget/missing"), encoding="utf-8")
        # The error names the record file, the reference and the pinned revision.
        with self.assertRaisesRegex(ValueError, r"^brain/records/sqlite-pins\.md: shared-engineering-brain:tool/nuget/missing/"
                                    r"\S+ at pinned revision [a-f0-9]{40}: .*pinned map"):
            check(self.root, mirror)

    def test_undeclared_alias(self):
        p = self.root / "brain/records/sqlite-pins.md"
        text = p.read_text(encoding="utf-8")
        changed = text.replace('shared_reference: "shared-engineering-brain:', 'shared_reference: "other-brain:', 1)
        self.assertNotEqual(changed, text)
        p.write_text(changed, encoding="utf-8")
        # A named message, not a KeyError's repr ("no revision: 'other-brain'").
        with self.assertRaisesRegex(ValueError, r"^brain/records/sqlite-pins\.md: other-brain:\S+ with no pinned revision: "
                                    r"brain/references\.json declares no alias 'other-brain'; declare it") as raised:
            check(self.root, mirror)
        self.assertNotRegex(str(raised.exception), r"revision: 'other-brain'$")

    def test_missing_pin_commit(self):
        references = self.root / "brain/references.json"
        declared = json.loads(references.read_text(encoding="utf-8"))
        missing = "f" * 40
        declared["shared-engineering-brain"]["revision"] = missing
        references.write_text(json.dumps(declared), encoding="utf-8")
        run = checker["subprocess"].check_output
        with patch.object(checker["subprocess"], "check_output", wraps=run) as calls:
            with self.assertRaisesRegex(ValueError, rf"^brain/records/sqlite-pins\.md: \S+ at pinned revision {missing}: "
                                        rf"the pinned commit {missing} is not in the engineering mirror clone") as raised:
                check(self.root, mirror)
        # Neither git's own "fatal:" line nor a CalledProcessError reaches the reader.
        self.assertNotRegex(str(raised.exception), r"fatal:|returned non-zero|Command \[")
        self.assertTrue(calls.call_args_list)
        for call in calls.call_args_list:
            self.assertIs(call.kwargs.get("stderr"), checker["subprocess"].DEVNULL, call.args)

    def test_missing_file_at_pinned_commit(self):
        revision = json.loads((self.root / "brain/references.json").read_text(encoding="utf-8"))["shared-engineering-brain"]["revision"]
        with self.assertRaisesRegex(ValueError, rf"^the engineering mirror has no records/missing\.md at pinned revision {revision}$"):
            checker["git_file"](mirror, revision, "records/missing.md")

    def cite(self, date):
        p = self.root / "brain/records/sqlite-pins.md"
        text = p.read_text(encoding="utf-8")
        changed = re.sub(r"(The shared review recorded this on )\d{4}-\d{2}-\d{2}:", rf"\g<1>{date}:", text, count=1)
        self.assertNotEqual(changed, text)
        p.write_text(changed, encoding="utf-8")

    def test_pin_older_than_citation(self):
        self.cite("2999-01-01")
        with self.assertRaisesRegex(ValueError, r"^brain/records/sqlite-pins\.md: shared-engineering-brain:\S+ at pinned "
                                    r"revision [a-f0-9]{40}: .*pinned revision is older than the record's citation"):
            check(self.root, mirror)

    def test_citation_older_than_pin(self):
        self.cite("2000-01-01")
        with self.assertRaisesRegex(ValueError, r"^brain/records/sqlite-pins\.md: .*citation is older than the pin"):
            check(self.root, mirror)

    def test_review_link_behind_pin(self):
        p = self.root / "brain/README.md"
        text = p.read_text(encoding="utf-8")
        pinned = json.loads((self.root / "brain/references.json").read_text(encoding="utf-8"))["shared-engineering-brain"]["revision"]
        old = "0" * 40
        changed = text.replace(f"shared-engineering-brain/blob/{pinned}/", f"shared-engineering-brain/blob/{old}/")
        self.assertNotEqual(changed, text)
        p.write_text(changed, encoding="utf-8")
        with self.assertRaisesRegex(ValueError, rf"^brain/README\.md: the shared review link for \S+ points to revision {old}, "
                                    rf"but brain/references\.json pins {pinned}"):
            check(self.root, mirror)

    def test_missing_shared_record_in_j07_finding(self):
        record = self.root / "brain/records/j07-worker-results.md"
        original = record.read_text(encoding="utf-8")
        record.write_text(original.replace("provider/deepseek", "provider/missing"), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, r"j07-worker-results\.md: .*pinned map"):
            check(self.root, mirror)

    def test_duplicate_shared_reference_in_j07_finding(self):
        record = self.root / "brain/records/j07-worker-results.md"
        original = record.read_text(encoding="utf-8")
        reference = 'shared_reference: "shared-engineering-brain:provider/deepseek"'
        duplicate = reference.replace(": ", ":", 1)
        record.write_text(original.replace(reference, f"{reference}\n{duplicate}"), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, r"j07-worker-results\.md: expected exactly one shared_reference"):
            check(self.root, mirror)

    def test_broken_local_source(self):
        p = self.root / "brain/sources/library-commons.md"
        p.write_text(p.read_text(encoding="utf-8").replace("Library.Commons.csproj)", "missing.csproj)"), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "source link"):
            check(self.root, mirror)

    def test_stale_diagram(self):
        p = self.root / "brain/README.md"
        p.write_text(p.read_text(encoding="utf-8").replace("decision -->|cites dated evidence from| review", "declaration -->|cites dated evidence from| review"), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "evidence diagram"):
            check(self.root, mirror)


if __name__ == "__main__":
    unittest.main()
