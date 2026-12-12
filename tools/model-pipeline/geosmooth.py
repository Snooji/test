import os
import json,struct,io,sys,numpy as np
from scipy import sparse
COMP={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
def smooth_geometry(j,views,iters=24,sig=0.1,lam=0.6,mu=-0.64,feat_deg=int(os.environ.get('FEAT',80))):
    def read(ai):
        a=j['accessors'][ai];bv=j['bufferViews'][a['bufferView']];dt=np.dtype(COMP[a['componentType']]);n=NC[a['type']]
        stride=bv.get('byteStride') or dt.itemsize*n
        raw=np.frombuffer(views[a['bufferView']],dtype=np.uint8)
        off=a.get('byteOffset',0)
        arr=np.lib.stride_tricks.as_strided(raw[off:],shape=(a['count'],n*dt.itemsize),strides=(stride,1)) if stride!=dt.itemsize*n else raw[off:off+a['count']*dt.itemsize*n].reshape(a['count'],n*dt.itemsize)
        return np.frombuffer(arr.tobytes(),dtype=dt).reshape(a['count'],n)
    def write(ai,data):
        a=j['accessors'][ai];bv=j['bufferViews'][a['bufferView']];dt=np.dtype(COMP[a['componentType']]);n=NC[a['type']]
        stride=bv.get('byteStride') or dt.itemsize*n;v=bytearray(views[a['bufferView']]);off=a.get('byteOffset',0)
        rows=data.astype(dt).reshape(a['count'],n).tobytes();rs=dt.itemsize*n
        for i in range(a['count']):v[off+i*stride:off+i*stride+rs]=rows[i*rs:(i+1)*rs]
        views[a['bufferView']]=bytes(v)
    prims=[p for m in j['meshes'] for p in m['primitives']]
    # gather
    P=[];F=[];base=0;meta=[]
    for p in prims:
        pos=read(p['attributes']['POSITION']).astype(np.float64);idx=read(p['indices']).reshape(-1,3).astype(np.int64)
        meta.append((p,base,len(pos)));P.append(pos);F.append(idx+base);base+=len(pos)
    pos=np.vstack(P);tri=np.vstack(F)
    key=np.round(pos/1e-5).astype(np.int64);_,wid,inv=np.unique(key,axis=0,return_index=True,return_inverse=True)
    inv=inv.reshape(-1);nw=len(wid);wp=pos[wid].copy();wt=inv[tri]
    wt=wt[(wt[:,0]!=wt[:,1])&(wt[:,1]!=wt[:,2])&(wt[:,0]!=wt[:,2])]
    # edges
    e=np.vstack([wt[:,[0,1]],wt[:,[1,2]],wt[:,[2,0]]]);es=np.sort(e,axis=1)
    u,cnt=np.unique(es,axis=0,return_counts=True);bound=np.zeros(nw,bool);bb=u[cnt==1];bound[bb.ravel()]=True
    I=np.concatenate([u[:,0],u[:,1]]);J=np.concatenate([u[:,1],u[:,0]])
    def vnormals(p):
        a,b,c=p[wt[:,0]],p[wt[:,1]],p[wt[:,2]];fn=np.cross(b-a,c-a)
        n=np.zeros((nw,3))
        for k in range(3):np.add.at(n,wt[:,k],fn)
        l=np.linalg.norm(n,axis=1,keepdims=True);return n/np.maximum(l,1e-12),fn
    def step(p,k):
        n,_=vnormals(p);w=np.exp(-(1-np.sum(n[I]*n[J],axis=1))/sig)
        W=sparse.csr_matrix((w,(I,J)),shape=(nw,nw));s=np.asarray(W.sum(axis=1)).ravel()
        avg=(W@p)/np.maximum(s,1e-12)[:,None];d=avg-p;d[bound]=0;d[s<1e-9]=0
        return p+k*d
    for it in range(iters):
        wp=step(wp,lam);wp=step(wp,mu)

    # ---- voxel plane snapping: flatten craters / wrinkles on axis-aligned faces and sharpen the edges between them
    tol=float(os.environ.get('TOL',0.03))
    from scipy.sparse.csgraph import connected_components
    moved=0
    for rnd,ang in enumerate([float(os.environ.get('ANG1',30)),float(os.environ.get('ANG2',40))]):
        if tol<=0:break
        a_,b_,c_=wp[wt[:,0]],wp[wt[:,1]],wp[wt[:,2]];fn=np.cross(b_-a_,c_-a_);fnu=fn/np.maximum(np.linalg.norm(fn,axis=1,keepdims=True),1e-12)
        ax=np.argmax(np.abs(fnu),axis=1);mx=np.abs(fnu[np.arange(len(wt)),ax]);sg=np.sign(fnu[np.arange(len(wt)),ax])
        cls=np.where(mx>np.cos(np.radians(ang)),ax*2+(sg>0),-1)
        nf=len(wt);ee=np.vstack([wt[:,[0,1]],wt[:,[1,2]],wt[:,[2,0]]]);fi=np.tile(np.arange(nf),3);ek=np.sort(ee,axis=1)
        o=np.lexsort((ek[:,1],ek[:,0]));ek=ek[o];fi=fi[o];same=(ek[1:]==ek[:-1]).all(axis=1)
        f1=fi[:-1][same];f2=fi[1:][same];ok=(cls[f1]>=0)&(cls[f1]==cls[f2]);f1=f1[ok];f2=f2[ok]
        G=sparse.csr_matrix((np.ones(len(f1)),(f1,f2)),shape=(nf,nf));_,lab=connected_components(G,directed=False)
        good={}
        for cidx in np.unique(lab[cls>=0]):
            fs=np.where((lab==cidx)&(cls>=0))[0];k=cls[fs[0]]//2;vs=np.unique(wt[fs].ravel());vals=wp[vs,k]
            if np.std(vals)<tol*0.8:good[cidx]=(k,float(np.median(vals)))
        rows=[];
        for corner in range(3):
            fsel=np.array([i for i in range(nf) if False]) if False else None
        V=[];K=[];C=[];PL=[]
        gl=np.array(list(good.keys()));
        if len(gl)==0:continue
        isg=np.isin(lab,gl)&(cls>=0)
        fsel=np.where(isg)[0]
        kk=np.array([good[l][0] for l in lab[fsel]]);pp=np.array([good[l][1] for l in lab[fsel]])
        for corner in range(3):
            V.append(wt[fsel,corner]);K.append(kk);C.append(lab[fsel]);PL.append(pp)
        V=np.concatenate(V);K=np.concatenate(K);C=np.concatenate(C);PL=np.concatenate(PL)
        key=V*3+K;u,first,inv2=np.unique(key,return_index=True,return_inverse=True)
        # one distinct component per (vertex, axis): otherwise ambiguous (steps / thin sheets) -> skip
        uc=np.unique(np.stack([inv2,C],axis=1),axis=0);cntc=np.bincount(uc[:,0],minlength=len(u))
        for gi in np.where(cntc==1)[0]:
            v=u[gi]//3;k=u[gi]%3;plane=PL[first[gi]]
            if bound[v]:continue
            if abs(wp[v,k]-plane)<tol*1.6:wp[v,k]=plane;moved+=1

    # ---- bilateral normal filtering (feature preserving): flatten craters/wrinkles, keep and sharpen real edges
    sigr=float(os.environ.get('SIGR',0.35));nit=int(os.environ.get('BN',0));vit=int(os.environ.get('VIT',20))
    if nit>0:
        nf=len(wt)
        B=sparse.csr_matrix((np.ones(nf*3),(np.repeat(np.arange(nf),3),wt.ravel())),shape=(nf,nw))
        Nb=(B@B.T).tocoo();fi_,fj_=Nb.row,Nb.col
        for rnd in range(2):
            a_,b_,c_=wp[wt[:,0]],wp[wt[:,1]],wp[wt[:,2]];fn=np.cross(b_-a_,c_-a_);area=np.linalg.norm(fn,axis=1)/2;n=fn/np.maximum(2*area[:,None],1e-12);cen=(a_+b_+c_)/3
            el=np.mean(np.linalg.norm(b_-a_,axis=1));ss=(el*1.5)**2
            for _ in range(nit):
                dn=np.sum((n[fi_]-n[fj_])**2,axis=1);dc=np.sum((cen[fi_]-cen[fj_])**2,axis=1)
                w=area[fj_]*np.exp(-dn/sigr**2)*np.exp(-dc/ss)
                acc=np.zeros((nf,3))
                for k in range(3):acc[:,k]=np.bincount(fi_,weights=w*n[fj_,k],minlength=nf)
                nn=acc/np.maximum(np.linalg.norm(acc,axis=1,keepdims=True),1e-12);n=np.where(np.linalg.norm(acc,axis=1,keepdims=True)>1e-12,nn,n)
            cnt=np.bincount(wt.ravel(),minlength=nw).astype(float)
            for _ in range(vit):
                cen=(wp[wt[:,0]]+wp[wt[:,1]]+wp[wt[:,2]])/3
                d=np.zeros((nw,3))
                for k in range(3):
                    off=np.sum(n*(cen-wp[wt[:,k]]),axis=1)[:,None]*n
                    for ax in range(3):d[:,ax]+=np.bincount(wt[:,k],weights=off[:,ax],minlength=nw)
                d/=np.maximum(cnt,1)[:,None];d[bound]=0;wp=wp+d
    # normals: smoothing-group aware, weighted by faces close to the vertex's average direction
    n0,fn=vnormals(wp);fl=np.linalg.norm(fn,axis=1,keepdims=True);fnu=fn/np.maximum(fl,1e-12);cosT=np.cos(np.radians(feat_deg))
    n=np.zeros((nw,3))
    for k in range(3):
        ok=(np.sum(fnu*n0[wt[:,k]],axis=1)>cosT)
        np.add.at(n,wt[:,k],fn*ok[:,None])
    l=np.linalg.norm(n,axis=1,keepdims=True);n=np.where(l>1e-12,n/np.maximum(l,1e-12),n0)
    # write back
    for p,b0,cnt in meta:
        w=inv[b0:b0+cnt];newp=wp[w]
        pa=p['attributes']['POSITION'];write(pa,newp);acc=j['accessors'][pa];acc['min']=newp.min(0).tolist();acc['max']=newp.max(0).tolist()
        if 'NORMAL' in p['attributes']:write(p['attributes']['NORMAL'],n[w])
    return float(np.abs(wp-pos[wid]).max())
