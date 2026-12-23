"""Regenerate the small, vendored MVT reader with Python 3.12 and esbuild."""
from pathlib import Path
import subprocess,json,tarfile,hashlib,base64,shutil,io
d=Path(__file__).resolve().parent
dst=d.parent/'app/cartography';tmp=d/'decode';tmp.mkdir(exist_ok=True)
def get(url):
 return subprocess.check_output(['curl','-fsSL','--max-time','30','--retry','2',url])
licenses=[]
for name,version in [('@mapbox/vector-tile','3.0.0'),('@mapbox/point-geometry','1.1.0'),('pbf','5.2.1')]:
 meta=json.loads(get('https://registry.npmjs.org/'+name.replace('/','%2f')+'/'+version))
 assert meta['name']==name and meta['version']==version
 blob=get(meta['dist']['tarball'])
 assert 'sha512-'+base64.b64encode(hashlib.sha512(blob).digest()).decode()==meta['dist']['integrity']
 root=tmp/'node_modules'/name;root.mkdir(parents=True,exist_ok=True)
 with tarfile.open(fileobj=io.BytesIO(blob)) as archive:
  for item in archive:
   if not item.isfile():continue
   target=root/item.name.removeprefix('package/')
   assert root.resolve() in target.resolve().parents
   target.parent.mkdir(parents=True,exist_ok=True)
   target.write_bytes(archive.extractfile(item).read())
 licenses.append(name+' '+version+'\n'+next(root.glob('LICENSE*')).read_text())
(dst/'Vector-LICENSE.txt').write_text('\n\n'.join(licenses))
(tmp/'reader.js').write_text('export {VectorTile} from "@mapbox/vector-tile";export {PbfReader} from "pbf";\n')
bundle=d.parent/'bundle'
subprocess.run([str(bundle) if bundle.exists() else 'esbuild','reader.js','--bundle','--format=esm','--outfile='+str(dst/'reader.mjs'),'--legal-comments=eof'],cwd=tmp,check=True)
