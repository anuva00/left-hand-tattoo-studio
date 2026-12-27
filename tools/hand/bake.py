import numpy as np, numba as nb, cv2, math, sys, json, os
from ras import *
d=np.load('hand1.npz');v,f=d['v'].astype(float),d['f'];u=np.load('uv.npz');uv=u['uv'].copy();isl=u['isl']
fs=np.load('fs.npy')[d['basesel']][d['own']]; n=normals(v,f); fc=v[f].mean(1)
WC,HC=45.0,30.0
uv[isl==0]+=[.35,.42]; uv[isl==1]+=[WC-.35-uv[isl==1].reshape(-1,2)[:,0].max(),.42]
print('uv',uv.reshape(-1,2).min(0),uv.reshape(-1,2).max(0))
SC=float(sys.argv[1]) if len(sys.argv)>1 else 1
W,H=int(4608*SC),int(3072*SC)
# ---- nails: flood from the sculpted nail plate, stopped by the groove around it
E={}
adj=[[] for _ in f]
for i,q in enumerate(f):
    for a in range(4):
        k=(min(q[a],q[(a+1)%4]),max(q[a],q[(a+1)%4]))
        if k in E: adj[i].append(E[k]);adj[E[k]].append(i)
        else: E[k]=i
fn=np.cross(v[f[:,2]]-v[f[:,0]],v[f[:,3]]-v[f[:,1]]);fn/=np.linalg.norm(fn,axis=1,keepdims=True)
NC=[];NF=[]
NP=[((-4.02,19.62,-1.77),(-.23,.28,.93),(-.31,.27,-.45,.38),-.2),((.62,21.69,-1.2),(.11,.39,.91),(-.55,.50,-.56,.62),.25),((3.59,22.2,-.05),(.14,.29,.95),(-.51,.50,-.50,.60),.13),
 ((6.62,20.41,-.06),(.21,.4,.89),(-.49,.44,-.44,.62),.16),((9.64,12.64,-2.36),(.73,-.63,.25),(-.66,.42,-.60,.60),.07)]
for i,(p,z,B,k) in enumerate(NP):
    z=np.array(z)/np.linalg.norm(z);a=np.array([0,1,0.]) if i<4 else np.array([.72,.6,0]);a=a-z*(a@z);a/=np.linalg.norm(a);x_=np.cross(a,z)
    NC.append((np.array(p),z));NF.append((np.array(p),x_,a,z,B,k))
# ---- texel positions
P=np.dstack([uv[...,0]/WC*W,(1-uv[...,1]/HC)*H])
attr=np.concatenate([v[f],np.zeros(f.shape)[...,None],n[f]],2)
fid=np.zeros(len(f)); 
FS={64:1,65:1,66:1,67:1,68:2,69:2,70:2,71:2,72:3,73:3,74:3,75:3,76:4,77:4,78:4,79:4,80:5,81:5,82:5,83:5}
for a,b in FS.items(): fid[fs==a]=b
T=tris(P);o,t=raster(T,tris(attr),W,H,False); nf=len(f)
face=np.where(t>=0,t%nf,0)
# ---- landmarks: finger axes and joints (palmar crease points)
def c(s): return fc[fs==s].mean(0)
def tip(s): return fc[np.isin(fs,s)]
J=[]  # finger, point, axis, kind(0 DIP,1 PIP,2 base)
seg={1:(64,65,66),2:(68,69,70),3:(72,73,74),4:(76,77,78),5:(80,81,82)}
PX={1:[(-3.72,18.3),(-3.05,16.8),(-2.25,15.2)],2:[(.35,19.6),(.15,17.6),(.08,15.5)],3:[(3.2,20.2),(2.7,18.1),(2.35,15.55)],4:[(6.1,18.45),(5.55,16.75),(4.8,14.8)],5:[(8.35,12.0),(6.6,9.9),(6.6,9.9)]}
for k,s in seg.items():
    A=[c(q) for q in s]
    for j,(a,b) in enumerate([(A[1],A[2]),(A[0],A[1]),(A[0],A[1])]):
        ax=(b-a)/np.linalg.norm(b-a)
        # point on the axis with given x,y projection
        x,y=PX[k][j]; p=a.copy(); tt=((np.array([x,y])-a[:2])@ax[:2])/(ax[:2]@ax[:2]); p=a+ax*tt
        J.append((k,j,*p,*ax))
J=np.array(J)
def pl(pts,m=14):
    pts=np.array(pts,float);q=np.vstack([2*pts[0]-pts[1],pts,2*pts[-1]-pts[-2]]);r=[]
    for i in range(1,len(q)-2):
        for s in np.linspace(0,1,m,endpoint=False):
            r.append(.5*((2*q[i])+(-q[i-1]+q[i+1])*s+(2*q[i-1]-5*q[i]+4*q[i+1]-q[i+2])*s*s+(-q[i-1]+3*q[i]-3*q[i+1]+q[i+2])*s**3))
    return np.array(r+[q[-2]])
def segs(L):
    S=[]
    for pts,w,h in L:
        r=pl(pts);m=len(r)-1
        for i in range(m):
            e=lambda i:min(1,min(i,m-i)/(.22*m)+.12)
            S.append((*r[i],*r[i+1],w,h*e(i),h*e(i+1)))
    return np.array(S)
veins=segs([([(-1.2,14.3),(-1.45,12.2),(-.9,9.6),(-1.25,7),(-.6,4),(-1.0,1),(-.5,-3.9)],.17,.034),
 ([(1.15,14.4),(1.0,12.4),(.35,10.6),(-.9,9.6)],.14,.028),([(3.35,13.9),(2.9,12),(2.0,10.2),(1.5,8),(1.75,5.5),(1.0,2.5),(1.4,-3.9)],.17,.032),
 ([(.35,10.6),(1.2,10.7),(2.0,10.2)],.12,.02),([(-2.3,13),(-2.2,10.5),(-1.25,7)],.12,.018),([(4.6,8.2),(3.2,6.6),(1.75,5.5)],.13,.022),([(-.6,4),(.4,3.2),(1.0,2.5)],.12,.018)])
lines=segs([([(5.3,11.5),(4.0,11.0),(2.4,10.0),(1.35,8.6),(1.1,7.2),(1.55,5.7)],.035,.055),
 ([(5.3,11.6),(4.0,11.5),(2.2,11.05),(.2,10.2),(-1.5,9.0)],.032,.045),([(-2.9,12.55),(-1.2,12.55),(.6,12.75),(2.3,13.3),(3.4,14.3)],.034,.052),
 ([(.55,6.4),(.7,8.4),(1.1,10.5),(1.4,12.4)],.026,.02),([(2.6,9.8),(3.4,8.6),(3.7,7.2)],.024,.013),([(3.3,10.3),(4.3,9.2),(4.8,7.9)],.024,.013),([(-2.7,11.4),(-1.6,11.2),(-.5,11.5)],.022,.013),([(-.9,8.2),(-1.5,7),(-1.9,5.8)],.022,.011),([(-2.3,13.4),(-1.2,13.6),(-.3,13.3)],.022,.012),
 ([(-2.6,4.7),(-.8,5.0),(.9,4.85),(2.6,4.5)],.034,.045),([(-2.6,4.0),(-.8,4.25),(.9,4.1),(2.4,3.8)],.032,.035),([(-1.9,2.9),(-.3,3.05),(1.4,2.9)],.026,.014)])
@nb.njit
def h3(x,y,z):
    s=math.sin(x*127.1+y*311.7+z*74.7)*43758.5453; return s-math.floor(s)
@nb.njit
def vn3(x,y,z):
    i,j,k=math.floor(x),math.floor(y),math.floor(z);a,b,c=x-i,y-j,z-k
    a=a*a*(3-2*a);b=b*b*(3-2*b);c=c*c*(3-2*c);r=0.
    for p in range(2):
        for q in range(2):
            for s in range(2): r+=h3(i+p,j+q,k+s)*(a if p else 1-a)*(b if q else 1-b)*(c if s else 1-c)
    return r*2-1
@nb.njit
def fbm(x,y,z,o):
    r=0.;a=.5
    for _ in range(o): r+=a*vn3(x,y,z);x=x*2.03+3.1;y=y*2.03+1.7;z=z*2.03+5.3;a*=.5
    return r
@nb.njit
def sm(a,b,x):
    t=min(1.,max(0.,(x-a)/(b-a))); return t*t*(3-2*t)
@nb.njit
def dseg(px,py,S,wob):
    # soft-max of the strokes -> returns height contribution
    best=0.;tint=0.
    for i in range(S.shape[0]):
        ax,ay,bx,by,w,h0,h1=S[i]
        if abs(px-(ax+bx)/2)>1.5 or abs(py-(ay+by)/2)>1.5: continue
        dx,dy=bx-ax,by-ay;t=((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy+1e-12);t=min(1.,max(0.,t))
        q=math.hypot(px-ax-t*dx,py-ay-t*dy)/w; g=math.exp(-q*q)*(h0+(h1-h0)*t)
        if g>best: best=g
    return best
@nb.njit(parallel=True)
def bake(o,face,mask,isl,fid,J,veins,lines):
    H,W=mask.shape;h=np.zeros((H,W),np.float32);C=np.zeros((H,W,4),np.float32)
    for y in nb.prange(H):
        for x in range(W):
            if not mask[y,x]: continue
            p=o[y,x];X,Y,Z=float(p[0]),float(p[1]),float(p[2]);na=sm(.35,.65,float(p[3]))
            back=isl[face[y,x]]==0;F=int(fid[face[y,x]]);nz=float(p[6])
            w1=fbm(X*1.3,Y*1.3,Z*1.3,3);w2=fbm(X*4+9,Y*4,Z*4,3);w3=fbm(X*14,Y*14+5,Z*14,2)
            r=0.;red=0.;vt=0.;cr=0.
            for i in range(J.shape[0]):
                if J[i,0]!=F and not (J[i,1]==2 and F==0): continue
                if J[i,0]==5 and J[i,1]==2: continue
                dx,dy,dz=X-J[i,2],Y-J[i,3],Z-J[i,4];s=dx*J[i,5]+dy*J[i,6]+dz*J[i,7]
                lat=math.sqrt(max(0.,dx*dx+dy*dy+dz*dz-s*s))
                if lat>1.7 or abs(s)>1.8: continue
                k=int(J[i,1])
                if back:
                    if k==2: continue
                    # knuckle wrinkles: bowed arcs around the joint
                    amp=(.022 if k==1 else .012);R=(.85 if k==1 else .42);nl=(9 if k==1 else 5)
                    sideways=1-sm(.75,1.05,abs(dx*J[i,6]-dy*J[i,5])) if J[i,0]!=5 else 1.
                    lt=abs(dx*J[i,6]-dy*J[i,5])
                    for q in range(nl):
                        s0=(q/(nl-1)*2-1)*R; bow=.30*(s0/R)*lt*lt
                        dd=s-(s0-bow)+.07*w1+.05*w2+.02*w3
                        ww=.028+.012*h3(q,i,1.)
                        g=math.exp(-(dd/ww)**2)*(1-.75*(s0/R)**2)*sideways*(.65+.6*w2+.35*h3(q,i,2.))
                        if g>0: r-=amp*g;cr+=.35*g
                    red+=.8*math.exp(-(s/ (R*.95))**2)*(1. if k==1 else .6)
                else:
                    nc=2 if k==1 else (1 if k==0 else 2)
                    for q in range(nc):
                        dd=s-(q*.17-.05*(nc-1))+.035*w2+.03*w1
                        a=.05 if q==0 else .022
                        if k==2: a*=.8
                        g=math.exp(-(dd/.036)**2)*(1. if k<2 else sm(1.25,.7,abs(dx*J[i,6]-dy*J[i,5])))
                        r-=a*g*(.8+.4*w2);cr+=g*.8
                    red+=.35*math.exp(-(s/.25)**2)
            if back:
                g=dseg(X+.12*w1+.05*w2,Y+.1*w2,veins,0.)*sm(.15,.6,nz);r+=g*(1-.3*cr);vt=g/.034
                # MCP knuckles blush
                for q in range(4):
                    kx=(-2.1,-.1,2.0,4.0)[q];ky=(12.9,13.5,13.7,13.1)[q];red+=.55*math.exp(-((X-kx)**2+(Y-ky)**2)/.5)
            elif F==0 or F==5:
                fade=sm(-.05,-.5,nz) if F==0 else sm(-.05,-.4,nz)
                g=dseg(X+.05*w1+.03*w2,Y+.05*w2,lines,0.)*fade;r-=g;cr+=g/.05
                # fine secondary palm creases
                q1=abs(fbm(X*1.6+20,Y*.9,Z,3));g=math.exp(-(q1/.018)**2)*.35;r-=.010*g*fade*sm(4.,5.5,Y);cr+=.2*g*sm(4.,5.5,Y)
            r+=.006*w3+.010*w2
            r*=1-na
            if na>0: r+=na*.0035*math.sin(vn3(X*3,Y*1.,Z)*2+ (X if F!=5 else (X-Y)*.7)*38)*.5
            tp=0.
            h[y,x]=r;C[y,x,0]=min(1.5,red);C[y,x,1]=min(1.2,vt);C[y,x,2]=min(1.,cr);C[y,x,3]=w1
    return h,C
mask=t>=0
nl=np.zeros((H,W),np.float32);NA_=np.zeros((H,W),np.float32);NB_=np.zeros((H,W),np.float32)
for p,x_,a,z,B,k in NF:
    q=o[...,:3]-p;near=(np.abs(q).max(-1)<1.1)&mask&(isl[face]==0)&((o[...,4:7]@z)>.15)
    qq=q[near];Y_=qq@a;X_=qq@x_-k*Y_;cx,cy,hx,hy=(B[0]+B[1])/2,(B[2]+B[3])/2,(B[1]-B[0])/2,(B[3]-B[2])/2
    u_=(X_-cx)/hx;v_=(Y_-cy)/hy;ee=np.where(v_<0,2.8,4.5);r=(np.abs(u_)**ee+np.abs(v_)**ee)**(1/ee)
    nl[near]=np.maximum(nl[near],np.clip(.5+(1-r)*hx/.05,0,1));NA_[near]=v_;NB_[near]=u_
o[...,3]=nl*.3+.35
h,C=bake(o,face,mask,isl,fid,J,veins,lines)
nailm=np.clip((o[...,3]-.35)/.3,0,1)*mask; nailm=nailm*nailm*(3-2*nailm)
back=(isl[face]==0)&mask
# soft dorsal/palmar blend from the normal and the island, so no colour line at the seam
X,Y,Z=o[...,0],o[...,1],o[...,2]
px=W/WC
def dil(a):
    m=(~mask).astype(np.uint8);_,lb=cv2.distanceTransformWithLabels(m,cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)
    ys,xs=np.where(mask);lut=np.zeros((lb.max()+1,2),np.int32);lut[lb[ys,xs]]=np.stack([ys,xs],1);q=lut[lb];return a[q[...,0],q[...,1]]
if len(sys.argv)>2 and sys.argv[2]=='zones':
    # How quickly a tattoo tends to fade, 0..1, from where the skin is: palm side, finger sides, joints, nail folds.
    def dil0(a):
        m=(~mask).astype(np.uint8);_,lb=cv2.distanceTransformWithLabels(m,cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)
        ys,xs=np.where(mask);lut=np.zeros((lb.max()+1,2),np.int32);lut[lb[ys,xs]]=np.stack([ys,xs],1);q=lut[lb];return a[q[...,0],q[...,1]]
    sub=lambda a:dil0(a.astype(np.float32))[::2,::2]
    N3=np.dstack([sub(o[...,4]),sub(o[...,5]),sub(o[...,6])]);N3/=np.linalg.norm(N3,axis=2,keepdims=True)+1e-9
    Fi=np.rint(sub(fid[face])).astype(int);FSi=np.rint(sub(fs[face])).astype(int);Xn,Yn,Zn=sub(X),sub(Y),sub(Z)
    sm=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
    dth=np.array([.73,-.63,.25]);dth/=np.linalg.norm(dth);dn=np.where(Fi==5,N3@dth,N3[...,2])
    risk=np.where(Fi>0,np.maximum(.36,sm(.80,.28,dn)),sm(.50,.0,dn)*sm(3.4,4.8,Yn))
    for row in J:
        if int(row[1])==2: continue
        d=np.stack([Xn-row[2],Yn-row[3],Zn-row[4]],-1);s_=d@row[5:8];R=.85 if int(row[1])==1 else .5
        risk=np.maximum(risk,(Fi==int(row[0]))*.8*np.exp(-(s_/R)**2))
    for kx,ky in ((-2.1,12.9),(-.1,13.5),(2.0,13.7),(4.0,13.1)): risk=np.maximum(risk,(Fi==0)*(dn>.2)*.5*np.exp(-((Xn-kx)**2+(Yn-ky)**2)/.8))
    risk=np.maximum(risk,np.isin(FSi,(66,67,70,71,74,75,78,79,82,83))*.62)
    risk=np.maximum(risk,np.exp(-((Yn-4.5)/1.0)**2)*(Fi==0)*np.where(dn>0,.34,.62))
    risk=np.maximum(risk,(Fi==0)*sm(13.7,14.5,Yn)*.72)                      # webbing between the fingers
    risk=np.maximum(risk,(sub(isl[face])>.5)*sm(4.6,5.6,Yn)*.85)            # anything on the palm panel above the wrist
    risk*=1-sub(nl)
    risk=cv2.GaussianBlur(risk.astype(np.float32),(0,0),4*SC)
    cv2.imwrite('out/zones.jpg',(np.clip(cv2.resize(risk,(1536,1024),interpolation=cv2.INTER_AREA),0,1)*255+.5).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,88]);print('zones',np.percentile(risk,[5,50,95]));sys.exit()
h=dil(h); hs=cv2.GaussianBlur(h,(0,0),.7)
gx=(np.roll(hs,-1,1)-np.roll(hs,1,1))*px/2; gy=-(np.roll(hs,-1,0)-np.roll(hs,1,0))*px/2
cav=np.clip(.5+(hs-cv2.GaussianBlur(h,(0,0),.09*px))/.05,0,1)
enc=lambda g:np.clip(.5+np.sign(g)*np.sqrt(np.abs(g)/1.6)*.5,0,1)   # sqrt-coded slope
rel=np.dstack([enc(gx),enc(gy),cav])
rel[cv2.distanceTransform((~mask).astype(np.uint8),cv2.DIST_L2,5)>32*SC]=.5
np.savez_compressed('dbg.npz',nailm=nailm[::4,::4],mask=mask[::4,::4])
os.makedirs('out',exist_ok=True)
cv2.imwrite('out/relief.jpg',(rel[...,::-1]*255+.5).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,90,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
# ---- albedo at half size
r2=lambda a:cv2.resize(a.astype(np.float32),(W//2,H//2),interpolation=cv2.INTER_AREA)
D=lambda a:dil(a.astype(np.float32))
nzs=D(o[...,6]);pal=np.where(D(back.astype(np.float32))>.5,1-np.clip((nzs+.75)/.6,0,1),1-np.clip((nzs+.35)/.35,0,1)); pal=pal*np.clip((D(Y)-3.0)/3,0,1)
fing=D(np.where(np.isin(fs[face],[66,70,74,78,82]),1,0)); 
tipd=np.zeros_like(h)
for s in (66,70,74,78,82):
    q=fc[fs==s];ax=q.mean(0)-fc[fs==s-1].mean(0);ax/=np.linalg.norm(ax);tp=q[(q@ax).argmax()]
    tipd=np.maximum(tipd,np.exp(-((D(X)-tp[0])**2+(D(Y)-tp[1])**2+(D(Z)-tp[2])**2)/1.1))
pal,red,vt,cr,w1,tipd,nm,cv=[r2(a) for a in (pal,D(C[...,0]),D(C[...,1]),D(C[...,2]),D(C[...,3]),tipd,D(nailm),cav)]
Xs,Ys,Zs=r2(D(X)),r2(D(Y)),r2(D(Z))
rng=np.random.default_rng(3)
@nb.njit(parallel=True)
def mott(X,Y,Z):
    a=np.zeros((X.shape[0],X.shape[1],3),np.float32)
    for i in nb.prange(X.shape[0]):
        for j in range(X.shape[1]):
            x,y,z=X[i,j],Y[i,j],Z[i,j]
            a[i,j,0]=fbm(x*2.2+4,y*2.2,z*2.2,4);a[i,j,1]=fbm(x*9,y*9+3,z*9,3);a[i,j,2]=fbm(x*3.1+40,y*3.1,z*3.1,3)
    return a
M=mott(Xs,Ys,Zs)
lin=lambda c:(np.array(c)/255.)**2.2
base=lin([206,158,132])*(1-pal[...,None])+lin([220,172,148])*pal[...,None]
A=base*(1+.16*M[...,:1]+.10*M[...,1:2])
rd=np.clip(.55*red+.55*tipd+.22*np.clip(M[...,2]*2,0,1)+.08*pal,0,1.2)[...,None]
A*=np.exp(-rd*np.array([.05,.42,.36]))
A*=np.exp(-np.clip(cr,0,1)[...,None]*np.array([.12,.30,.30]))*(1-.18*(.5-cv)[...,None]*2)
A*=np.exp(-np.clip(vt,0,1.2)[...,None]*np.array([.19,.075,.02]))
# lunula and free edge
lun=np.zeros_like(nm);free=np.zeros_like(nm)
va,ub=r2(D(NA_)),r2(D(NB_))
r=np.hypot((va+1)/.42,ub/.62);lun=np.clip((1.1-r)/.35,0,1)*(nm>.3);free=np.clip((va+.16*ub**2-.86)/.07,0,1)*(nm>.3)
NA=lin([226,168,156])*np.ones_like(A); NA=NA*(1-.55*lun[...,None])+lin([236,208,198])*.55*lun[...,None]; NA=NA*(1-.8*free[...,None])+lin([238,226,210])*.8*free[...,None]
A=A*(1-nm[...,None])+NA*nm[...,None]
# sparse freckles
fr=np.zeros(A.shape[:2],np.float32);ys,xs=np.where(r2(back)>.9);pk=rng.choice(len(ys),70)
for q in pk: cv2.circle(fr,(int(xs[q]),int(ys[q])),int(rng.integers(1,4)*max(1,W/4608)),float(rng.uniform(.15,.5)),-1,cv2.LINE_AA)
fr=cv2.GaussianBlur(fr,(0,0),1.1);A*=np.exp(-fr[...,None]*np.array([.5,.8,1.0])*(1-nm[...,None]))
srgb=np.clip(A,0,1)**(1/2.2)
far=cv2.distanceTransform((~mask[::2,::2]).astype(np.uint8),cv2.DIST_L2,5)>24*SC;srgb[far]=srgb[~far].mean(0)
cv2.imwrite('out/albedo.jpg',(srgb[...,::-1]*255+.5).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,90,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
ms=np.dstack([nm,pal,tipd]);ms=cv2.resize(ms,(1536,1024),interpolation=cv2.INTER_AREA)
cv2.imwrite('out/masks.jpg',(np.clip(ms,0,1)[...,::-1]*255+.5).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,92,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
np.savez('packed.npz',uv=uv,isl=isl,fs=fs)
os.system('ls -la out')
