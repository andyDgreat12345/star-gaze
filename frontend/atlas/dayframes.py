"""Check up to 15 recent true-color scenes for a usable daytime comparison."""
import satellite as s
from satellite import ThreadPoolExecutor,datetime,src,out,write,Image,np,json,base,io
def main():
 frames=[];images=[]
 saved=json.loads((out/'satellite.json').read_text())
 latest=saved['day']['date']
 with ThreadPoolExecutor(max_workers=5) as pool:
  s.pool=pool
  for i in range(1,16):
   day=(datetime.date.fromisoformat(latest)-datetime.timedelta(days=i)).isoformat()
   try:frame,meta=s.pair(True,day)
   except Exception as e:
    print('issue',day,e);continue
   im=Image.open(src/'daylight-check.png').convert('RGB')
   a=np.asarray(im).astype(float)[:,:,0]
   k=np.mean(a[55:267,54:458]>165)
   print(day,'bright-fraction',round(k,3),flush=True)
   frames.append((k,frame,meta));images.append(im)
   if i>=7 and min(t[0] for t in frames)<.05:break
 if not frames:return
 canvas=Image.new('RGB',(256*3,152*((len(images)+2)//3)))
 for k,im in enumerate(images):
  canvas.paste(im.resize((256,152)),((k%3)*256,(k//3)*152))
 canvas.save(src/'day-compare.png')
 frames=sorted(frames,key=lambda r:r[0])
 print('least obscured candidates',[(k,frame['date']) for k,frame,m in frames[:3]])
 write(out/'dayframes.json',[dict(percent=float(k),image=frame,metadata=meta) for k,frame,meta in frames])
if __name__=='__main__':main()
