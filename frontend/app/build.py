from pathlib import Path
import base64,subprocess,shutil
root=Path(__file__).resolve().parent
dist=root/'dist';dist.mkdir(exist_ok=True)
bundle=root.parent/'bundle'
subprocess.run([str(bundle) if bundle.exists() else 'esbuild','main.js','--loader:.csv=text','--loader:.txt=text','--define:import.meta.url=""','--bundle','--preserve-symlinks','--minify','--outfile=dist/city.js','--legal-comments=eof'],cwd=root,check=True)
html=(root/'index.html').read_text()
css=(root/'cartography/maplibre-gl.css').read_text()+'\n'+(root/'city.css').read_text().replace('manrope.woff2','data:font/woff2;base64,'+base64.b64encode((root/'manrope.woff2').read_bytes()).decode())
css+='\n'+(root/'testing.css').read_text()+'\n'+(root/'atlas/atlas.css').read_text()+'\n'+(root/'atlas/edition.css').read_text()
(dist/'city.css').write_text(css)
(dist/'index.html').write_text(html)
js=(dist/'city.js').read_text().replace('</script','<\\/script')
pack=root/'atlas/tiles.json'
shutil.copy2(pack,dist/'tiles.json')
(dist/'MapLibre-LICENSE.txt').write_text('\n\n'.join((root/'cartography'/f).read_text() for f in ['MapLibre-LICENSE.txt','Vector-LICENSE.txt']))
single=html.replace('<link rel="stylesheet" href="city.css"><script defer src="city.js"></script>','<style>'+css+'</style>').replace('</body>','<script type="application/json" id="szpack">'+pack.read_text()+'</script><script>'+js+'</script></body>')
(dist/'Star Gaze.html').write_text(single)

