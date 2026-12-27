import numpy as np, numba as nb
@nb.njit(cache=True)
def raster(P,A,W,H,zbuf):
    K=A.shape[2]; out=np.zeros((H,W,K),np.float32); tid=-np.ones((H,W),np.int32); Z=np.full((H,W),-1e9,np.float32)
    for t in range(P.shape[0]):
        a,b,c=P[t,0],P[t,1],P[t,2]
        d=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
        if d==0: continue
        x0=max(0,int(np.floor(min(a[0],b[0],c[0])-.5)));x1=min(W-1,int(np.ceil(max(a[0],b[0],c[0]))))
        y0=max(0,int(np.floor(min(a[1],b[1],c[1])-.5)));y1=min(H-1,int(np.ceil(max(a[1],b[1],c[1]))))
        for y in range(y0,y1+1):
            for x in range(x0,x1+1):
                px=x+.5;py=y+.5
                w1=((px-a[0])*(c[1]-a[1])-(py-a[1])*(c[0]-a[0]))/d
                w2=((b[0]-a[0])*(py-a[1])-(b[1]-a[1])*(px-a[0]))/d
                w0=1-w1-w2
                if w0>=-1e-4 and w1>=-1e-4 and w2>=-1e-4:
                    z=w0*a[2]+w1*b[2]+w2*c[2] if zbuf else 0
                    if z>Z[y,x]:
                        Z[y,x]=z;tid[y,x]=t
                        for k in range(K): out[y,x,k]=w0*A[t,0,k]+w1*A[t,1,k]+w2*A[t,2,k]
    return out,tid
def normals(v,f):
    n=np.zeros_like(v);q=v[f];fn=np.cross(q[:,2]-q[:,0],q[:,3]-q[:,1])
    for a in range(4): np.add.at(n,f[:,a],fn)
    return n/np.linalg.norm(n,axis=1,keepdims=True)
def tris(q): return np.concatenate([q[:,[0,1,2]],q[:,[0,2,3]]])
