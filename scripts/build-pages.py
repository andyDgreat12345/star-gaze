"""Prepare the static demo after running the frontend build."""

from pathlib import Path
from shutil import copy2


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'frontend' / 'app' / 'dist'
PAGES = ROOT / 'docs'


def main():
    html = (DIST / 'index.html').read_text(encoding='utf-8')
    html = html.replace('<html lang="en">', '<html lang="en" data-edition="browser">', 1)
    PAGES.mkdir(exist_ok=True)
    (PAGES / 'index.html').write_text(html, encoding='utf-8')
    (PAGES / '.nojekyll').touch()
    for source, name in (
        ('city.js', 'city.js'),
        ('city.css', 'city.css'),
        ('tiles.json', 'atlas-pack.json'),
        ('MapLibre-LICENSE.txt', 'MapLibre-LICENSE.txt'),
    ):
        copy2(DIST / source, PAGES / name)


if __name__ == '__main__':
    main()
