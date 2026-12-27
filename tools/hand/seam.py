import numpy as np, collections
d=np.load('hand1.npz');v,f,uv=d['v'],d['f'],d['uv']
E=collections.defaultdict(list)
for i,q in enumerate(f):
    for a in range(4):
        E[(min(q[a],q[(a+1)%4]),max(q[a],q[(a+1)%4]))].append((i,a))
def uvat(i,vid): return uv[i][list(f[i]).index(vid)]
seam=set();adj=[[] for _ in f]
for k,l in E.items():
    if len(l)==2:
        i,j=l[0][0],l[1][0]
        if max(np.abs(uvat(i,k[0])-uvat(j,k[0])).max(),np.abs(uvat(i,k[1])-uvat(j,k[1])).max())>1e-4: seam.add(k)
        else: adj[i].append(j);adj[j].append(i)
lab=-np.ones(len(f),int);n=0
for s in range(len(f)):
    if lab[s]<0:
        st=[s];lab[s]=n
        while st:
            x=st.pop()
            for y in adj[x]:
                if lab[y]<0: lab[y]=n;st.append(y)
        n+=1
c=v[f].mean(1)
for i in range(n): print(i,(lab==i).sum(),c[lab==i].min(0).round(1),c[lab==i].max(0).round(1),c[lab==i].mean(0).round(1))
np.savez('seam.npz',lab=lab,seam=np.array(sorted(seam)))
# where three islands meet
vs=collections.defaultdict(set)
for i,q in enumerate(f):
    for a in q: vs[a].add(lab[i])
J=[k for k,s in vs.items() if len(s)>=3]; print([(k,vs[k],v[k].round(2)) for k in J])
from PIL import Image,ImageDraw
I=Image.new('RGB',(1400,900),'white');D=ImageDraw.Draw(I);C=['#e88','#8c8','#88e','#ec6','#c8c','#6cc']
for k,(sx,dirn) in enumerate([(1,1),(-1,-1)]):
    o=np.argsort(c[:,2]*dirn)
    for i in o: D.polygon([(350+700*k+sx*(p[0]-2)*30,860-(p[1]+6)*28) for p in v[f[i]]],fill=C[lab[i]%6])
I.save('lab.png')
