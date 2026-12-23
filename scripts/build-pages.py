"""Prepare the static demo after running the frontend build."""

from pathlib import Path
from shutil import copy2


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'frontend' / 'app' / 'dist'
PAGES = ROOT / 'docs'


PRODUCT_URL = 'https://andydgreat12345.github.io/stellargaze/#cloud-demo'
PRODUCT_RETURN_STYLE = """<style>
.product-return {
  min-height: 44px;
  color: inherit;
  text-decoration: none;
}
.product-return-label {
  display: block;
  margin-top: 4px;
  font: 700 11px/1.2 system-ui, sans-serif;
  letter-spacing: 0;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.product-return:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 3px;
}
</style>"""


def render_browser_page(html: str) -> str:
    html = html.replace('<html lang="en">', '<html lang="en" data-edition="browser">', 1)
    html = html.replace(
        '<div class="brand">',
        f'<a class="brand product-return" href="{PRODUCT_URL}" '
        'aria-label="Back to the StellarGaze product website">',
        1,
    )
    html = html.replace(
        '</svg><span>Star <em>Gaze</em></span></div>',
        '</svg><span>Star <em>Gaze</em>'
        '<span class="product-return-label">← Back to product</span></span></a>',
        1,
    )
    return html.replace('</head>', f'{PRODUCT_RETURN_STYLE}\n</head>', 1)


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
