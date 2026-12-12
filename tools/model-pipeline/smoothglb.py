import json,struct,io,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from geosmooth import smooth_geometry
from PIL import Image,ImageFilter,ImageEnhance
def process(src,dst,size=2048):
    d=open(src,'rb').read();n=struct.unpack('<I',d[12:16])[0];j=json.loads(d[20:20+n]);bo=20+n+8
    bl=struct.unpack('<I',d[20+n:24+n])[0];bin_=d[bo:bo+bl]
    roles={}
    for m in j['materials']:
        p=m.get('pbrMetallicRoughness',{})
        for role,t in [('base',p.get('baseColorTexture')),('mr',p.get('metallicRoughnessTexture')),('normal',m.get('normalTexture')),('ao',m.get('occlusionTexture')),('emi',m.get('emissiveTexture'))]:
            if t: roles[j['textures'][t['index']]['source']]=role
    views=[bin_[bv.get('byteOffset',0):bv.get('byteOffset',0)+bv['byteLength']] for bv in j['bufferViews']]
    print('  geometry max move',round(smooth_geometry(j,views,iters=int(os.environ.get('ITERS',24))),4))
    for idx,img in enumerate(j.get('images',[])):
        role=roles.get(idx,'base');im=Image.open(io.BytesIO(views[img['bufferView']])).convert('RGB')
        if im.width>size: im=im.resize((size,size),Image.LANCZOS)
        if role=='base':
            im=im.filter(ImageFilter.MedianFilter(7)).filter(ImageFilter.GaussianBlur(1.4))
            im=ImageEnhance.Color(im).enhance(1.12); im=ImageEnhance.Contrast(im).enhance(0.92)
            # lift baked-in dark creases so the surface reads as clean matte plastic
            im=im.point(lambda v:int(255*((v/255)**0.9)))
        elif role=='normal': im=Image.new('RGB',(256,256),(128,128,255))
        elif role=='mr': im=Image.new('RGB',(64,64),(0,255,0)) # glTF: G=roughness 1, B=metal 0
        elif role=='ao': im=im.filter(ImageFilter.GaussianBlur(2)); im=Image.blend(im,Image.new('RGB',im.size,(255,255,255)),0.6)
        b=io.BytesIO()
        if img.get('mimeType')=='image/png': im.save(b,'PNG',optimize=True)
        else: im.save(b,'JPEG',quality=90)
        views[img['bufferView']]=b.getvalue()
    out=bytearray();
    for bv,v in zip(j['bufferViews'],views):
        while len(out)%4:out.append(0)
        bv['byteOffset']=len(out);bv['byteLength']=len(v);out+=v
    while len(out)%4:out.append(0)
    j['buffers'][0]['byteLength']=len(out)
    for m in j['materials']:
        p=m.get('pbrMetallicRoughness')
        if p and 'metallicRoughnessTexture' in p: p['roughnessFactor']=0.8;p['metallicFactor']=0.0
    js=json.dumps(j,separators=(',',':')).encode();
    while len(js)%4:js+=b' '
    tot=12+8+len(js)+8+len(out)
    open(dst,'wb').write(struct.pack('<4sII',b'glTF',2,tot)+struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(out),b'BIN\0')+out)
for f in sys.argv[1:]: process('orig/%s.glb'%f,'../../client/public/models/movers/%s.glb'%f);print(f,'ok')
