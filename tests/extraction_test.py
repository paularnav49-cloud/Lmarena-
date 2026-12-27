import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
import zipfile

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'extract_project.py'
spec = importlib.util.spec_from_file_location('extract_project', SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ExtractionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        module.ROOT = self.root
        self.workflow = self.root / '.github/workflows/build-apk.yml'
        self.workflow.parent.mkdir(parents=True)
        self.workflow.write_text('name: Build Android APK\n')
        self.extraction = self.root / module.EXTRACTION
        self.extraction.write_text('name: Extract HabitIsland project\n')
        (self.root / 'README.md').write_text('important existing file')

    def tearDown(self):
        self.temp.cleanup()

    def archive(self, wrapper='', extra=None):
        path = self.root / 'HabitIsland-Batch6.zip'
        with zipfile.ZipFile(path, 'w') as archive:
            for name in module.REQUIRED:
                data = b'name: Build Android APK\n' if name == module.BUILD else b'name: Extract HabitIsland project\n' if name == module.EXTRACTION else b'{}'
                info = zipfile.ZipInfo(wrapper + name)
                info.external_attr = (0o755 << 16) if name == 'android/gradlew' else (0o644 << 16)
                archive.writestr(info, data)
            archive.writestr(wrapper + 'README.md', 'HabitIsland project README')
            for name, data in (extra or {}).items():
                archive.writestr(wrapper + name, data)
        return path

    def test_root_archive_preserves_unrelated_files_and_mode(self):
        path = self.archive(extra={'src/app.ts': 'new'})
        module.extract(path.name)
        self.assertEqual((self.root / 'README.md').read_text(), 'important existing file')
        self.assertEqual((self.root / 'README-HabitIsland.md').read_text(), 'HabitIsland project README')
        self.assertEqual((self.root / 'src/app.ts').read_text(), 'new')
        self.assertEqual((self.root / 'android/gradlew').stat().st_mode & 0o777, 0o755)
        self.assertTrue(path.exists())

    def test_single_wrapper_is_removed(self):
        path = self.archive(wrapper='HabitIsland/')
        module.extract(path.name)
        self.assertTrue((self.root / 'package.json').is_file())
        self.assertFalse((self.root / 'HabitIsland').exists())

    def test_traversal_is_rejected_before_writing(self):
        path = self.archive(extra={'../escape.txt': 'bad'})
        with self.assertRaises(ValueError): module.extract(path.name)
        self.assertFalse((self.root.parent / 'escape.txt').exists())

    def test_git_metadata_is_rejected(self):
        path = self.archive(wrapper='HabitIsland/', extra={'.git/config': 'bad'})
        with self.assertRaisesRegex(ValueError, 'Git metadata'): module.extract(path.name)

    def test_duplicate_paths_are_rejected(self):
        path = self.archive(extra={'src/duplicate.ts': 'first'})
        with zipfile.ZipFile(path, 'a') as archive:
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter('ignore', UserWarning)
                archive.writestr('src/duplicate.ts', 'second')
        with self.assertRaisesRegex(ValueError, 'Duplicate ZIP path'): module.extract(path.name)

    def test_missing_bootstrap_workflow_is_explained(self):
        self.workflow.unlink()
        path = self.archive()
        with self.assertRaisesRegex(ValueError, 'Bootstrap file missing'): module.extract(path.name)

    def test_extraction_workflow_is_not_overwritten(self):
        self.extraction.write_text('custom extraction workflow')
        path = self.archive()
        module.extract(path.name)
        self.assertEqual(self.extraction.read_text(), 'custom extraction workflow')

    def test_existing_workflow_is_not_overwritten(self):
        self.workflow.write_text('custom workflow')
        path = self.archive()
        module.extract(path.name)
        self.assertEqual(self.workflow.read_text(), 'custom workflow')


if __name__ == '__main__': unittest.main()
