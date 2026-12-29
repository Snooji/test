import io
import json
import os
import struct
import sys

sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from geosmooth import smooth_geometry
from PIL import Image, ImageEnhance, ImageFilter


def _mblur(a,m,r):
    # blur only inside the mask so colours never bleed across UV islands
    from PIL import ImageFilter as F
    mm=Image.fromarray((m*255).astype('uint8')).filter(F.GaussianBlur(r));mm=np.asarray(mm,dtype=np.float32)/255+1e-4
    ch=[np.asarray(Image.fromarray((a[...,c]*m).clip(0,255).astype('uint8')).filter(F.GaussianBlur(r)),dtype=np.float32)/mm for c in range(3)]
    return np.stack(ch,-1)
def clean_base(im):
    a=np.asarray(im,dtype=np.float32);r,g,b=a[...,0],a[...,1],a[...,2]
    for m,rad in [((b>r+30)&(b>g+30),32),((g>140)&(b>140)&(r<150),8)]:  # visor glass, light panels
        m=m.astype(np.float32);sm=_mblur(a,m,rad)
        if rad>=30: sm=np.minimum(sm,np.array([40,30,135],dtype=np.float32))*0.6+sm*0.4 # deep navy glass, no pale reflection squares
        a=np.where(m[...,None]>0.5,sm,a)
    return Image.fromarray(a.clip(0,255).astype('uint8'))
def clean_emissive(im):
    a=np.asarray(im,dtype=np.float32);lum=a.max(-1);m=(lum>90).astype(np.float32)
    from PIL import ImageFilter as F
    mi=Image.fromarray((m*255).astype('uint8')).filter(F.MedianFilter(5));m=np.asarray(mi,dtype=np.float32)/255
    col=np.array([70,235,235],dtype=np.float32);return Image.fromarray((m[...,None]*col).astype('uint8'))
def process(src,dst,size=2048):
    with open(src,'rb') as fh:d=fh.read()
    n=struct.unpack('<I',d[12:16])[0];j=json.loads(d[20:20+n]);bo=20+n+8
    bl=struct.unpack('<I',d[20+n:24+n])[0];bin_=d[bo:bo+bl]
    roles={}
    for m in j['materials']:
        p=m.get('pbrMetallicRoughness',{})
        for role,t in [('base',p.get('baseColorTexture')),('mr',p.get('metallicRoughnessTexture')),('normal',m.get('normalTexture')),('ao',m.get('occlusionTexture')),('emi',m.get('emissiveTexture'))]:
            if t: roles[j['textures'][t['index']]['source']]=role
    views=[bin_[bv.get('byteOffset',0):bv.get('byteOffset',0)+bv['byteLength']] for bv in j['bufferViews']]
    print('  geometry max move',round(smooth_geometry(j,views,iters=int(os.environ.get('ITERS','24'))),4))
    for idx,img in enumerate(j.get('images',[])):
        role=roles.get(idx,'base');im=Image.open(io.BytesIO(views[img['bufferView']])).convert('RGB')
        if im.width>size: im=im.resize((size,size),Image.LANCZOS)
        if role=='emi' and os.environ.get('CLEAN'): im=clean_emissive(im)
        elif role=='emi': pass # keep the light panels crisp: no blur
        elif role=='base' and os.environ.get('CLEAN'): im=clean_base(im) # UV islands are tiny: blurring would bleed neighbouring colours, so only resize
        elif role=='base':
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
    with open(dst,'wb') as fh:fh.write(struct.pack('<4sII',b'glTF',2,tot)+struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(out),b'BIN\0')+out)
for f in sys.argv[1:]: process(f'orig/{f}.glb',f'../../client/public/models/movers/{f}.glb');print(f,'ok')
