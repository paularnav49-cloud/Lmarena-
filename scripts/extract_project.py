#!/usr/bin/env python3
"""Safely overlay the complete HabitIsland ZIP. Never deletes repository files."""
from pathlib import Path, PurePosixPath
import os
import shutil
import stat
import sys
import zipfile

ROOT = Path.cwd().resolve()
EXTRACTION = '.github/workflows/extract-project.yml'
BUILD = '.github/workflows/build-apk.yml'
REQUIRED = ['package.json', 'package-lock.json', 'capacitor.config.ts', 'src/main.ts', 'android/gradlew', 'android/app/build.gradle', 'android/gradle/wrapper/gradle-wrapper.jar', BUILD, EXTRACTION]
MAX_TOTAL = 250 * 1024 * 1024
MAX_FILES = 10000


def safe_name(name):
    if not name or '\\' in name or ':' in name or name.startswith('/'):
        raise ValueError(f'Unsafe ZIP path: {name!r}')
    parts = name.rstrip('/').split('/')
    if not parts or any(part in ('', '.', '..') for part in parts):
        raise ValueError(f'Unsafe ZIP path: {name!r}')
    if '.git' in parts:
        raise ValueError(f'ZIP must not contain Git metadata: {name!r}')
    if '__MACOSX' in parts:
        return None
    return '/'.join(parts)


def extract(zip_path):
    archive = Path(zip_path)
    if archive.is_absolute() or '..' in archive.parts:
        raise ValueError('ZIP path must be relative to the repository root.')
    archive = (ROOT / archive).resolve()
    if not archive.is_relative_to(ROOT) or not archive.is_file():
        raise ValueError(f'ZIP not found at repository root: {zip_path}')
    with zipfile.ZipFile(archive) as zf:
        infos = [info for info in zf.infolist() if not info.filename.startswith('__MACOSX/')]
        if len(infos) > MAX_FILES or sum(info.file_size for info in infos) > MAX_TOTAL:
            raise ValueError('ZIP exceeds safety limits (10,000 files / 250 MB).')
        names = {}
        for info in infos:
            name = safe_name(info.filename)
            if name is None:
                continue
            if name in names:
                raise ValueError(f'Duplicate ZIP path: {name}')
            if stat.S_ISLNK(info.external_attr >> 16):
                raise ValueError(f'Symbolic links are not allowed: {name}')
            names[name] = info
        prefix = ''
        if 'package.json' not in names:
            roots = {name.split('/')[0] for name in names if '/' in name}
            if len(roots) == 1:
                candidate = next(iter(roots))
                if f'{candidate}/package.json' in names:
                    prefix = candidate + '/'
        for required in REQUIRED:
            if prefix + required not in names:
                raise ValueError(f'ZIP is missing {required}. It must be the complete HabitIsland project ZIP.')
        # GitHub's default GITHUB_TOKEN cannot create/update workflow files. The build
        # workflow is supplied separately as a bootstrap file; never overwrite a differing copy.
        existing_build = ROOT / BUILD
        if not existing_build.is_file():
            raise ValueError('Bootstrap file missing: .github/workflows/build-apk.yml. Upload the supplied build-apk.yml copy first; GitHub blocks creation of workflow files by GITHUB_TOKEN.')
        extracted = 0
        for name, info in names.items():
            if info.is_dir() or (prefix and not name.startswith(prefix)):
                continue
            relative = name[len(prefix):] if prefix else name
            if not relative:
                continue
            destination = ROOT.joinpath(*PurePosixPath(relative).parts)
            if not destination.resolve().is_relative_to(ROOT):
                raise ValueError(f'Path escapes repository: {relative}')
            if destination.is_symlink() or any(parent.is_symlink() for parent in destination.parents if parent != ROOT and parent.is_relative_to(ROOT)):
                raise ValueError(f'Repository path contains a symlink: {relative}')
            if relative in (EXTRACTION, BUILD) and destination.exists():
                if destination.read_bytes() != zf.read(info):
                    print(f'::warning::Preserving existing {relative}; it differs from the ZIP. Update it manually if needed.')
                continue
            if relative in ('README.md', '.gitignore', 'LICENSE') and destination.exists() and destination.read_bytes() != zf.read(info):
                alternate = {'README.md': 'README-HabitIsland.md', '.gitignore': 'docs/HabitIsland.gitignore', 'LICENSE': 'LICENSE-HabitIsland.txt'}[relative]
                destination = ROOT / alternate
                if destination.exists():
                    print(f'::warning::Preserving existing {relative} and {alternate}.')
                    continue
                print(f'::warning::Preserving existing {relative}; ZIP copy saved as {alternate}.')
            destination.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info) as source, destination.open('wb') as target:
                shutil.copyfileobj(source, target)
            mode = (info.external_attr >> 16) & 0o777
            if mode:
                os.chmod(destination, mode)
            extracted += 1
        print(f'Extracted {extracted} project files at repository root (wrapper: {prefix or "none"}).')
        print('Existing workflows and unrelated repository files were preserved; nothing was deleted.')


if __name__ == '__main__':
    try:
        extract(sys.argv[1] if len(sys.argv) > 1 else 'HabitIsland-Batch7.zip')
    except (ValueError, OSError, zipfile.BadZipFile) as error:
        print(f'::error::{error}', file=sys.stderr)
        sys.exit(1)
