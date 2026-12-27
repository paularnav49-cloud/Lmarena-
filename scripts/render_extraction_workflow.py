#!/usr/bin/env python3
"""Mirror the standalone extraction script into the GitHub workflow."""
from pathlib import Path

root = Path(__file__).resolve().parent.parent
script = (root / 'scripts/extract_project.py').read_text().rstrip()
header = '''name: Extract HabitIsland project

on:
  workflow_dispatch:
    inputs:
      zip_path:
        description: 'Repository-root ZIP filename (upload it unchanged)'
        required: true
        default: 'HabitIsland-Batch7.zip'
        type: string

permissions:
  contents: write

concurrency:
  group: habitisland-extract-${{ github.ref }}
  cancel-in-progress: false

jobs:
  extract:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0
          persist-credentials: true
      - name: Safely extract complete project ZIP
        env:
          ZIP_PATH: ${{ inputs.zip_path }}
        run: |
          python3 - "$ZIP_PATH" <<'PY'
'''
footer = '''
          PY
      - name: Commit extracted project without deleting repository files
        run: |
          git config user.name 'github-actions[bot]'
          git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
          git add -A -- .
          if git diff --cached --quiet; then
            echo 'No changes to commit.'
          else
            git commit -m 'Extract complete HabitIsland project'
            git push origin HEAD:"$GITHUB_REF_NAME"
          fi
'''
body = '\n'.join('          ' + line if line else '' for line in script.splitlines())
(root / '.github/workflows/extract-project.yml').write_text(header + body + footer)
print('Rendered .github/workflows/extract-project.yml')
