import numpy as np
d=np.load('hand0.npz');v=d['v'].astype(float)
c=v.mean(0)
w=v[v[:,2]<.93]; w=w-w.mean(0)
U,S,Vt=np.linalg.svd(w,full_matrices=False); print(S,Vt)
n=Vt[2]; 
# dorsal faces outward (+x)
if n[0]<0:n=-n
# long axis: forearm end -> middle tip
lo=v[v[:,2]<.74].mean(0); y=lo-v[(v[:,2]>.90)&(v[:,2]<.92)].mean(0); y-=n*(y@n); y/=np.linalg.norm(y)
x=np.cross(y,n)
R=np.stack([x,y,n]); print(np.linalg.det(R))
org=v[(v[:,2]>.905)&(v[:,2]<.925)].mean(0)
p=(v-org)@R.T*101  # cm, 6% up => ~19cm hand
np.savez('hand1.npz',**{**{k:d[k] for k in d.files},'v':p,'bv':(d['bv']-org)@R.T*101}); print(p.min(0),p.max(0))
