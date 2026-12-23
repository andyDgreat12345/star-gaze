"""Build a local, redistributable OSM street index from a regional .osm.pbf (pip install osmium)."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3

ap = argparse.ArgumentParser(description=__doc__)
ap.add_argument('extract', type=Path, help='Regional .osm.pbf, Overpass JSON, or ohsome GeoJSON')
ap.add_argument('output', type=Path)
ap.add_argument('--bbox', required=True, help='south,west,north,east inside the extract')
ap.add_argument('--source', required=True, help='Dated source PBF URL')
ap.add_argument('--region', required=True)
ap.add_argument('--as-of', help='Map snapshot date for GeoJSON')
ap.add_argument('--partial', action='store_true', help='Mark inputs as a partial feature inventory')
args = ap.parse_args()
south, west, north, east = map(float,args.bbox.split(','))
assert -85 <= south < north <= 85 and -180 <= west < east <= 180
args.output.parent.mkdir(parents=True,exist_ok=True)
tmp=args.output.with_suffix('.building.sqlite')
tmp.unlink(missing_ok=True)
db=sqlite3.connect(tmp)
db.executescript('CREATE TABLE metadata(json TEXT); CREATE TABLE feature(id INTEGER PRIMARY KEY,osm TEXT,tags TEXT,coords TEXT); CREATE VIRTUAL TABLE bounds USING rtree(id,w,e,s,n);')
kept=['highway','entrance','barrier','kerb','footway','name','name:en','place','area','access','foot','indoor','tunnel','level','location','service','covered']
highways={'residential','living_street','footway','pedestrian','primary','secondary','tertiary','unclassified','crossing'}
def add(osm_id,tags,coords):
    if not coords:return
    xs,ys=zip(*coords)
    bounds=(min(xs),max(xs),min(ys),max(ys))
    if bounds[0]>east or bounds[1]<west or bounds[2]>north or bounds[3]<south:return
    fields={k:tags[k] for k in kept if k in tags}
    key=db.execute('INSERT INTO feature(osm,tags,coords) VALUES(?,?,?)',
                   (osm_id,json.dumps(fields,ensure_ascii=False),json.dumps(coords,separators=(',',':')))).lastrowid
    db.execute('INSERT INTO bounds VALUES(?,?,?,?,?)',(key,*bounds))

if args.extract.suffix=='.pbf':
    import osmium
    class Collector(osmium.SimpleHandler):
        def node(self,n):
            if not n.location.valid() or not (west<=n.location.lon<=east and south<=n.location.lat<=north):return
            if 'entrance' in n.tags or 'kerb' in n.tags or n.tags.get('barrier')=='kerb' or n.tags.get('highway')=='crossing':
                add('node/'+str(n.id),n.tags,[(n.location.lon,n.location.lat)])
        def way(self,w):
            if w.tags.get('highway') not in highways and w.tags.get('place')!='square' and w.tags.get('barrier')!='kerb':return
            if any(not n.location.valid() for n in w.nodes):return
            add('way/'+str(w.id),w.tags,[(n.location.lon,n.location.lat) for n in w.nodes])
    with osmium.io.Reader(str(args.extract)) as reader:timestamp=reader.header().get('osmosis_replication_timestamp')
    Collector().apply_file(str(args.extract),locations=True,idx='flex_mem')
else:
    payload=json.loads(args.extract.read_text())
    if 'elements' in payload:
        if payload.get('remark'):raise ValueError(payload['remark'])
        timestamp=payload['osm3s']['timestamp_osm_base']
        for obj in payload['elements']:
            if obj['type']=='node':coords=[[obj['lon'],obj['lat']]]
            elif obj['type']=='way':coords=[[n['lon'],n['lat']] for n in obj.get('geometry',[])]
            else:continue
            add(obj['type']+'/'+str(obj['id']),obj.get('tags',{}),coords)
    else:
        assert payload['type']=='FeatureCollection' and args.as_of
        timestamp=args.as_of
        for obj in payload['features']:
            geom=obj.get('geometry') or {};kind=geom.get('type')
            if kind not in ('Point','LineString','Polygon'):continue
            coords=geom['coordinates'];props=obj['properties'];osm_id=props.get('@osmId') or obj.get('id')
            if not isinstance(osm_id,str) or osm_id.split('/')[0] not in ('way','node'):continue
            add(osm_id,props,[coords] if kind=='Point' else coords[0] if kind=='Polygon' else coords)
meta=dict(region=args.region,bbox=[south,west,north,east],source=args.source,
          source_sha256=hashlib.sha256(args.extract.read_bytes()).hexdigest(),as_of=timestamp,partial=args.partial,
          attribution='© OpenStreetMap contributors',license='ODbL 1.0',schema=1)
count=db.execute('SELECT count(*) FROM feature').fetchone()[0]
if not count:raise SystemExit('No features in the requested area.')
db.execute('INSERT INTO metadata VALUES(?)',(json.dumps(meta),));db.commit();db.close();os.replace(tmp,args.output)
print(json.dumps({**meta,'features':count,'bytes':args.output.stat().st_size}))
