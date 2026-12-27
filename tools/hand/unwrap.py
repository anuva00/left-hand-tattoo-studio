import bpy,sys,numpy as np,collections,time
d=np.load('/home/user/work/hand1.npz');s=np.load('/home/user/work/seam.npz');v,f,lab=d['v'],d['f'],s['lab']
E=collections.defaultdict(list);VE=collections.defaultdict(set)
for i,q in enumerate(f):
    for a in range(4):
        x,y=int(q[a]),int(q[(a+1)%4]);E[(min(x,y),max(x,y))].append(i);VE[x].add(y);VE[y].add(x)
key=lambda a,b:(min(a,b),max(a,b))
seam={k for k,l in E.items() if len(l)==2 and {lab[l[0]],lab[l[1]]}=={0,1}}
for J in (484,405):
    prev=[w for w in VE[J] if key(J,w) in seam][0];cur=J;n=0
    while True:
        fs=set(E[key(prev,cur)])
        nx=[w for w in VE[cur] if w!=prev and not fs&set(E[key(w,cur)])]
        if any(len(E[key(cur,w)])==1 for w in VE[cur]) or not nx:break
        if len(nx)>1: nx=[max(nx,key=lambda w:(v[w]-v[cur])@(v[cur]-v[prev])/np.linalg.norm(v[w]-v[cur]))]
        seam.add(key(cur,nx[0]));prev,cur=cur,nx[0];n+=1
        if n>200:break
    print(J,n,v[cur])
bpy.ops.wm.read_factory_settings(use_empty=True)
me=bpy.data.meshes.new('h');me.from_pydata(v.tolist(),[],f.tolist());o=bpy.data.objects.new('h',me);bpy.context.scene.collection.objects.link(o)
bpy.context.view_layer.objects.active=o;o.select_set(True);me.uv_layers.new(name='UV')
for e in me.edges:
    e.use_seam=key(*e.vertices) in seam
bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
t=time.time()
bpy.ops.uv.unwrap(method='MINIMUM_STRETCH',iterations=40,fill_holes=False,no_flip=True,margin=0)
print('t',time.time()-t);bpy.ops.object.mode_set(mode='OBJECT')
uv=np.empty(len(me.loops)*2,np.float32);me.uv_layers[0].data.foreach_get('uv',uv);uv=uv.reshape(-1,4,2).astype(float)
isl=-np.ones(len(f),int);adj=collections.defaultdict(list)
for k,l in E.items():
    if len(l)==2 and k not in seam: adj[l[0]].append(l[1]);adj[l[1]].append(l[0])
n=0
for a in range(len(f)):
    if isl[a]<0:
        st=[a];isl[a]=n
        while st:
            x=st.pop()
            for y in adj[x]:
                if isl[y]<0:isl[y]=n;st.append(y)
        n+=1
print('islands',n,np.bincount(isl))
P=v[f]
ar=lambda q:np.linalg.norm(np.cross(q[:,2]-q[:,0],q[:,3]-q[:,1]),axis=1)/2
def ar2(q):a=q[:,2]-q[:,0];b=q[:,3]-q[:,1];return (a[:,0]*b[:,1]-a[:,1]*b[:,0])/2
for i in range(n):
    m=isl==i; sgn=np.sign(np.median(ar2(uv[m])));print(i,'sign',sgn)
    k=np.sqrt(ar(P[m]).sum()/abs(ar2(uv[m])).sum());uv[m]*=k
    q=uv[m].reshape(-1,2);xy=P[m].reshape(-1,3)[:,:2].copy()
    if P[m].reshape(-1,3)[:,2].mean()<-.5: xy[:,0]*=-1   # palm seen from the palm side
    q0=q.mean(0);x0=xy.mean(0);U,S,Vt=np.linalg.svd((q-q0).T@(xy-x0));R=(U@np.diag([1,np.linalg.det(U@Vt)])@Vt)
    uv[m]=(uv[m]-q0)@R
    lo=uv[m].reshape(-1,2).min(0);hi=uv[m].reshape(-1,2).max(0);print('size cm',hi-lo,'back' if P[m][...,2].mean()>-.5 else 'palm',P[m][...,2].mean())
    st=np.sqrt(np.abs(ar2(uv[m]))/ar(P[m]));print('scale pct',np.percentile(st,[1,5,50,95,99]).round(3))
    uv[m]-=lo
np.savez('/home/user/work/uv.npz',uv=uv,isl=isl)
