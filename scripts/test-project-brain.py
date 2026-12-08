"""Regression controls against a local copy of the real project and pinned evidence."""
import runpy
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

checker = runpy.run_path(str(Path(__file__).with_name("check-brain.py")))
check = checker["check"]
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
        with self.assertRaisesRegex(ValueError, "pinned map"):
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
