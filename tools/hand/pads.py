import numpy as np,json
k=np.load('packed.npz');uv,isl,fs=k['uv'],k['isl'],k['fs'];c=uv.mean(1);P=[]
for s in (66,70,74,78,82):
    a=c[(fs==s)&(isl==1)].mean(0);b=c[(fs==s-1)&(isl==1)].mean(0);d=a-b;P.append([round(float(x),3) for x in (*a,np.arctan2(d[1],d[0]))])
j=json.load(open('/home/user/app/assets/hand.json'));j['pads']=P;json.dump(j,open('/home/user/app/assets/hand.json','w'));print(P)
