#!/usr/bin/env python3
"""Package all project sources, native config, workflows and assets (not caches)."""
from pathlib import Path
import os
import stat
import sys
import zipfile

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / 'HabitIsland-Batch8.zip'
EXCLUDED = {'.git', 'node_modules', 'dist', 'build', 'artifacts', '.gradle', '.idea', '.vscode', '__pycache__', '.pytest_cache', '.DS_Store'}


def include(path):
    parts = path.relative_to(ROOT).parts
    if any(part in EXCLUDED for part in parts):
        return False
    if path.name == 'local.properties' or path.name.endswith(('.zip', '.apk', '.log', '.jks', '.keystore')) or (path.name.startswith('.env') and path.name != '.env.example'):
        return False
    if path.name in ('capacitor.config.json', 'capacitor.plugins.json') and 'assets' in parts:
        return False
    if 'assets' in parts and 'public' in parts and 'android' in parts:
        return False
    if path.name == '.npmkeep':
        return False
    return True


def package():
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    files = []
    # Prune generated/cache directories before descending: Path.rglob traversed the large
    # Gradle build tree even though every file there was later excluded.
    for base, directories, filenames in os.walk(ROOT, topdown=True):
        base_path = Path(base)
        directories[:] = sorted(name for name in directories if name not in EXCLUDED and name != '.git')
        for filename in filenames:
            path = base_path / filename
            if include(path):
                files.append(path)
    files.sort()
    required = ['package.json', 'package-lock.json', 'src/main.ts', 'android/gradlew', 'android/gradle/wrapper/gradle-wrapper.jar', '.github/workflows/build-apk.yml', '.github/workflows/extract-project.yml']
    for name in required:
        if not (ROOT / name).is_file():
            raise SystemExit(f'Missing required project file: {name}')
    with zipfile.ZipFile(OUTPUT, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in files:
            name = path.relative_to(ROOT).as_posix()
            info = zipfile.ZipInfo(name)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = ((stat.S_IMODE(path.stat().st_mode) & 0o777) << 16) | 0x20
            info.create_system = 3
            archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    print(f'Packaged {len(files)} files to {OUTPUT} ({OUTPUT.stat().st_size:,} bytes)')


if __name__ == '__main__':
    package()
