"""Prepare the static demo after running the frontend build."""

from pathlib import Path
import re
from shutil import copy2


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'frontend' / 'app' / 'dist'
PAGES = ROOT / 'docs'
THEME = Path(__file__).with_name('stellargaze-pages.css')
PRODUCT_URL = 'https://andydgreat12345.github.io/stellargaze/#cloud-demo'


def render_browser_page(html: str) -> str:
    html = html.replace('<html lang="en">', '<html lang="en" data-edition="browser">', 1)
    html = html.replace('<title>Star Gaze · Shenzhen</title>', '<title>StellarGaze · Cloud System Demo</title>', 1)
    html = html.replace('name="theme-color" content="#f9f6ee"', 'name="theme-color" content="#090f14"', 1)
    html = html.replace('name="color-scheme" content="light dark"', 'name="color-scheme" content="dark"', 1)
    html = re.sub(r'^<link rel="icon" [^\n]*\n', '', html, count=1, flags=re.MULTILINE)
    html = re.sub(
        r'<div class="brand">.*?</svg><span>Star <em>Gaze</em></span></div>',
        '<div class="brand">StellarGaze</div>',
        html,
        count=1,
        flags=re.DOTALL,
    )
    html = html.replace(
        '<div class="actions">',
        f'<div class="actions"><nav aria-label="Product site"><a class="product-nav" href="{PRODUCT_URL}">Product</a></nav>',
        1,
    )
    theme = THEME.read_text(encoding='utf-8').rstrip()
    return html.replace('</head>', f'<style>\n{theme}\n</style>\n</head>', 1)


def main():
    html = render_browser_page((DIST / 'index.html').read_text(encoding='utf-8'))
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
