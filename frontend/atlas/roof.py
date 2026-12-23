"""Summarize the modeled heights at grid centers inside a footprint's exterior."""
from pathlib import Path
import math,json,numpy as np
from statistics import median
base=Path(__file__).resolve().parent
grid=np.load(base/'src/cnbh.npy',mmap_mode='r')
source=json.loads((base/'built/height-source.json').read_text())
n=source['n']
def tile_sampler(x,y):
 u0=(x-source['x'])*n;v0=(y-source['y'])*n
 def sample(ring):
  if len(ring)<3:return 0
  # Test centers of the reprojected modeled grid. The tile-edge buffer comes
  # from its neighbor so both fragments of a roof use the same sample lattice.
  step=4096//n;half=step//2
  a,b=zip(*ring);low=math.ceil((min(b)-half)/step);high=math.ceil((max(b)-half)/step)
  values=[];strong=False
  for j in range(low,high):
   z=step*j+half
   edges=[]
   for k,(p,q) in enumerate(ring):
    r,s=ring[k-1]
    if (q>z)!=(s>z):edges.append(p+(r-p)*(z-q)/(s-q))
   edges.sort()
   for start,end in zip(edges[::2],edges[1::2]):
    i0=math.ceil((start-half)/step);i1=math.ceil((end-half)/step)
    for i in range(i0,i1):
     if not (0<=j+v0<grid.shape[0] and 0<=i+u0<grid.shape[1]):continue
     strong=True;v=int(grid[j+v0,i+u0])
     if v>0:values.append(v)
  if not strong:
   i=u0+math.floor(sum(a)/len(a)/step);j=v0+math.floor(sum(b)/len(b)/step)
   if 0<=j<grid.shape[0] and 0<=i<grid.shape[1]:
    v=int(grid[j,i])
    if v>0:values.append(v)
  return int(round(median(values))) if values else 0
 return sample
