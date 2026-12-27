import numpy as np, trimesh, json
from trimesh.ray.ray_pyembree import RayMeshIntersector
from ras import *
d=np.load('hand1.npz');k=np.load('packed.npz');v,f=d['v'],d['f'];uv=k['uv'];n=normals(v,f)
m=trimesh.Trimesh(v,np.concatenate([f[:,[0,1,2]],f[:,[0,2,3]]]),process=False);R=RayMeshIntersector(m)
rng=np.random.default_rng(1);N=len(v)
ao=np.zeros(N);th=np.zeros(N);S=48
for s in range(S):
    r=rng.normal(size=(N,3));r/=np.linalg.norm(r,axis=1,keepdims=True);w=n+r*.999;w/=np.linalg.norm(w,axis=1,keepdims=True)
    # open forearm end does not count as occluder; hits farther than 6 cm fade
    loc=R._scale if False else None
    o=v+n*.02;h=R.intersects_location(o,w,multiple_hits=False);D=np.full(N,99.);D[h[1]]=np.linalg.norm(h[0]-o[h[1]],axis=1);ao+=1-np.exp(-D/2.2)
    if s<24:
        w2=-n+r*.45;w2/=np.linalg.norm(w2,axis=1,keepdims=True);o=v-n*.02;h=R.intersects_location(o,w2,multiple_hits=False);D=np.full(N,3.);D[h[1]]=np.minimum(3,np.linalg.norm(h[0]-o[h[1]],axis=1));th+=D
ao/=S;th/=24
import scipy.sparse as sp
e=np.concatenate([f[:,[a,(a+1)%4]] for a in range(4)]);e=np.concatenate([e,e[:,::-1]]);M_=sp.csr_matrix((np.ones(len(e)),(e[:,0],e[:,1])),(N,N));M_.data[:]=1;dg=np.asarray(M_.sum(1)).ravel()
for _ in range(6): ao=.5*ao+.5*(M_@ao)/dg;th=.5*th+.5*(M_@th)/dg
print(np.percentile(ao,[1,50,99]),np.percentile(th,[1,50,99]))
WC,HC=45.,30.
key=np.concatenate([f.reshape(-1,1).astype(float),np.round(uv.reshape(-1,2),4)],1)
u,ix,inv=np.unique(key,axis=0,return_index=True,return_inverse=True);vi=u[:,0].astype(int);UV=uv.reshape(-1,2)[ix]
F=inv.reshape(-1,4);
# split quads on the shorter diagonal
q=v[f];s=np.linalg.norm(q[:,0]-q[:,2],axis=1)<=np.linalg.norm(q[:,1]-q[:,3],axis=1)
T=np.concatenate([np.where(s[:,None],F[:,[0,1,2]],F[:,[0,1,3]]),np.where(s[:,None],F[:,[0,2,3]],F[:,[1,2,3]])])
o=np.lexsort((T[:,1],T.min(1)));T=T[o];tq=np.tile(np.arange(len(f)),2)[o]
P=v[vi];M=len(vi);print(M,len(T))
# tangent: dP/du
e1=P[T[:,1]]-P[T[:,0]];e2=P[T[:,2]]-P[T[:,0]];a=UV[T[:,1]]-UV[T[:,0]];b=UV[T[:,2]]-UV[T[:,0]];det=a[:,0]*b[:,1]-a[:,1]*b[:,0]
print('flips',(det<=0).sum())
t=(e1*b[:,1:2]-e2*a[:,1:2])/np.maximum(det,1e-9)[:,None]*np.abs(det)[:,None];tn=np.zeros_like(P)
for c in range(3): np.add.at(tn,T[:,c],t)
nn=n[vi];tn-=nn*(tn*nn).sum(1,keepdims=True);tn/=np.linalg.norm(tn,axis=1,keepdims=True)+1e-9
lo,hi=P.min(0),P.max(0)
buf=b''.join([np.round((P-lo)/(hi-lo)*65535).astype('<u2').tobytes(),np.round(nn*32767).astype('<i2').tobytes(),np.round(tn*32767).astype('<i2').tobytes(),
 np.round(np.clip(UV/[WC,HC],0,1)*65535).astype('<u2').tobytes(),T.astype('<u2').tobytes(),np.round(ao[vi]*255).astype('u1').tobytes(),np.round(np.clip(th[vi]/3,0,1)*255).astype('u1').tobytes(),k['isl'][tq].astype('u1').tobytes()])
assert M<65536
open('out/hand.bin','wb').write(buf);json.dump(dict(verts=M,tris=len(T),lo=lo.tolist(),hi=hi.tolist(),cm=[WC,HC]),open('out/hand.json','w'));print(len(buf),open('out/hand.json').read())
