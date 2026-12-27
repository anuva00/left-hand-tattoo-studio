import numpy as np, collections
d=np.load('body.npz'); V,F,UV,own,bv,bf=[d[k] for k in ('V','F','UV','own','bv','bf')]
E2F=collections.defaultdict(list); VE=collections.defaultdict(set)
for i,f in enumerate(bf):
    for a in range(4):
        u,v=int(f[a]),int(f[(a+1)%4]); E2F[(min(u,v),max(u,v))].append(i); VE[u].add(v);VE[v].add(u)
ax=np.array([-.2,.35,.9]);ax/=np.linalg.norm(ax)
def loop(u,v):
    L=[u,v]
    while len(L)<200:
        a,b=L[-2],L[-1]
        if len(VE[b])!=4: return None
        fs=set(E2F[(min(a,b),max(a,b))])
        nx=[w for w in VE[b] if w!=a and not fs&set(E2F[(min(w,b),max(w,b))])]
        if len(nx)!=1: return None
        if nx[0]==L[0]: return L
        L.append(nx[0])
best=None
for u in range(len(bv)):
    if bv[u,0]>.24 and .92<bv[u,2]<1.0:
        for v in VE[u]:
            e=bv[v]-bv[u]
            if abs(e@ax)/np.linalg.norm(e)<.35:
                L=loop(u,v)
                if L:
                    z=bv[L][:,2].mean(); 
                    if best is None or abs(z-0.955)<abs(best[0]-0.955): best=(z,L)
print(best[0],len(best[1]))
L=best[1]; cutE={(min(a,b),max(a,b)) for a,b in zip(L,L[1:]+L[:1])}
s=int(np.argmax(bv[bf].mean(1)[:,0])); seen={s};st=[s]
while st:
    f=st.pop()
    for a in range(4):
        u,v=int(bf[f][a]),int(bf[f][(a+1)%4]);k=(min(u,v),max(u,v))
        if k in cutE: continue
        for g in E2F[k]:
            if g not in seen: seen.add(g);st.append(g)
sel=np.zeros(len(bf),bool);sel[list(seen)]=True;print('faces',sel.sum())
hi=sel[own]; f=F[hi];uv=UV[hi];own2=own[hi]
u,inv=np.unique(f,return_inverse=True); f=inv.reshape(-1,4);v=V[u]
bu,binv=np.unique(bf[sel],return_inverse=True)
np.savez('hand0.npz',basesel=np.where(sel)[0],v=v,f=f,uv=uv,own=np.unique(own2,return_inverse=True)[1],bv=bv[bu],bf=binv.reshape(-1,4))
print(v.shape,f.shape,v.min(0),v.max(0),uv.reshape(-1,2).min(0),uv.reshape(-1,2).max(0))
from PIL import Image,ImageDraw
I=Image.new('RGB',(1100,1100),'white');D=ImageDraw.Draw(I);q=uv.reshape(-1,2);lo=q.min(0);sc=1060/(q.max(0)-lo).max()
for a in uv[::4]: D.polygon([tuple(p) for p in (a-lo)*sc+20],outline=(60,60,60))
I.save('uv0.png')
