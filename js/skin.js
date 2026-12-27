// Skin rendering. The right pane is drawn in four steps:
//   1 shadow map   2 diffuse light, highlights and skin colour kept apart   3 light blurred through the skin
//   (separable subsurface scattering, red travels furthest)   4 colour and highlights put back on top.
// Ink is part of the skin colour, so light scatters over it and highlights stay above it, as in real skin.
import * as THREE from 'three';

const quad = new THREE.BufferGeometry();
quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const VQ = `precision highp float; in vec3 position; out vec2 q; void main(){ q=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;

const COMMON = `precision highp float; precision highp int;
uniform sampler2D tAlb,tRel,tMask,tInk,tDet,tZone; uniform vec2 cm; uniform float tone,zones; uniform int look; uniform vec3 pads[5]; uniform float relief;
vec3 lin(vec3 c){ return pow(c,vec3(2.2)); }
vec2 slope(vec2 c){ vec2 e=c*2.-1.; return sign(e)*max(abs(e)-.008,0.)*abs(e)*1.6; }
vec3 skin(vec2 t,vec3 m){ vec3 a=lin(texture(tAlb,t).rgb);
  return a*exp(-(tone-.28)*vec3(1.5,2.05,2.45)*(1.-.62*m.g)*(1.-.75*m.r)); }
// fade zones: skin that sheds or rubs and loses ink early. Amber hatching = fades sooner, red = fades fast.
vec3 zoned(vec3 a,vec2 t){ if(zones<.5) return a; float z=texture(tZone,t).r; vec2 c=t*cm;
  float lo=smoothstep(.22,.34,z),hi=smoothstep(.56,.70,z),w=mix(.34,.2,hi),d=abs(fract((c.x+c.y)/w)-.5)*2.,line=1.-smoothstep(.42,.58,d);
  return mix(a,mix(vec3(.90,.52,.04),vec3(.80,.05,.04),hi),lo*mix(.22,.72,line)*mix(.8,1.,hi)); }
// ink sits in the dermis: look 0 = stencil transfer on the surface, 1 = fresh, 2 = healed, 3 = line art, 4 = years later
// years on, ink has crept about half a millimetre sideways whatever the zoom, so the blur is set in skin distance
vec4 aged(vec2 t){ vec2 sz=vec2(textureSize(tInk,0)),dx=dFdx(t*sz),dy=dFdy(t*sz); float l0=.5*log2(max(max(dot(dx,dx),dot(dy,dy)),1e-8)),L=log2(.03*sz.x/cm.x);
  return mix(textureLod(tInk,t,max(l0,L)),textureLod(tInk,t,max(l0,L+1.3)),.5)*1.12; }
vec3 inked(vec3 a,vec2 t,out float wet,out float cover){
  vec4 k=look==2?mix(texture(tInk,t),texture(tInk,t,2.2),.65):look==4?aged(t):texture(tInk,t); k=clamp(k,0.,1.);
  if(look==4){ float z=texture(tZone,t).r,n=texture(tDet,t*cm/2.6).b,n2=texture(tDet,t*cm/.9+.21).b; k*=clamp(1.-z*(.3+.9*smoothstep(.5,.85,n))-.14*n2,0.,1.); }
  cover=max(k.r,max(k.g,k.b)); wet=look==1?cover:0.;
  if(look==0){ float s=cover*(.86+.14*texture(tDet,t*cm/1.5).b); return mix(a,vec3(.085,.035,.30),s*.9); }
  float h=look==2?1.:look==4?1.7:0.;
  vec3 bk=mix(vec3(.012,.012,.014),vec3(.030,.036,.044),h);
  a=mix(a,mix(bk,bk+a*.05,h),k.r*(look==3?1.:mix(.97,.93,h)));
  a=mix(a,mix(vec3(.42,.012,.012),vec3(.34,.03,.026),h),k.g*mix(.93,.82,h));
  a=mix(a,mix(vec3(.02,.07,.32),vec3(.04,.09,.25),h),k.b*mix(.93,.82,h));
  if(look==1){ vec4 n=texture(tInk,t,5.5); float r=clamp(max(n.r,max(n.g,n.b))*1.3-cover,0.,1.); a*=exp(-r*vec3(.02,.36,.30)); }
  return a; }
vec2 ridges(vec2 c,vec3 m){ // fingerprints
  vec2 g=vec2(0.); float best=1.; vec2 bp=vec2(0.);
  for(int i=0;i<5;i++){ vec2 d=c-pads[i].xy; float s=sin(pads[i].z),k=cos(pads[i].z); vec2 l=vec2(dot(d,vec2(s,-k)),dot(d,vec2(k,s))); float r=length(l/vec2(.95,1.35)); if(r<best){best=r;bp=l;} }
  if(best>=1.) return g;
  vec2 w=bp+.05*vec2(sin(bp.y*5.+1.),sin(bp.x*4.)); float ph=length(vec2(w.x*1.15,(w.y-.12)*.85-.25*w.x*w.x))/.052;
  vec2 dp=vec2(dFdx(ph),dFdy(ph)); float f=1.-smoothstep(.18,.5,length(dp)); 
  vec2 dir=normalize(bp+vec2(1e-4)); return dir*sin(ph*6.2832)*.16*f*smoothstep(1.,.7,best)*m.g; }
`;

const VS_SKIN = `precision highp float;
in vec3 position,normal,tangent; in vec2 uv; in float ao,thick; uniform mat4 vp; uniform vec2 cm;
out vec3 P,N,T; out vec2 U; out float A,H;
void main(){ P=position; N=normal; T=tangent; U=uv/cm; A=ao; H=thick*3.; gl_Position=vp*vec4(position,1.); }`;

const FS_SKIN = COMMON + `
in vec3 P,N,T; in vec2 U; in float A,H;
layout(location=0) out vec4 oD; layout(location=1) out vec4 oS; layout(location=2) out vec4 oA;
uniform vec3 eye,Lk,Lf,Lr,camUp,camRight; uniform vec3 Ck,Cf,Cr; uniform mat4 lightVP; uniform sampler2D tSh; uniform float near,far; uniform vec3 fwd; uniform float sss;
const vec2 PD[16]=vec2[16](vec2(-.94,-.40),vec2(.95,-.77),vec2(-.09,-.93),vec2(.34,.29),vec2(-.92,.46),vec2(-.82,-.88),vec2(-.38,.28),vec2(.97,.76),vec2(.44,-.98),vec2(.54,-.47),vec2(-.26,-.42),vec2(.79,.19),vec2(-.24,1.),vec2(-.81,.91),vec2(.20,.79),vec2(.14,-.14));
float shadow(vec3 p){ vec4 c=lightVP*vec4(p,1.); vec3 s=c.xyz*.5+.5; float a=6.2832*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))),r=0.; mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a));
  float bl=0.,bn=0.; for(int i=0;i<16;i+=2){ float d=texture(tSh,s.xy+R*PD[i]*.02).r; if(d<s.z-.004){bl+=d;bn++;} }
  if(bn<.5) return 1.; float pen=clamp((s.z-bl/bn)*.22,.0016,.022);
  for(int i=0;i<16;i++) r+=step(s.z-.0035,texture(tSh,s.xy+R*PD[i]*pen).r); return r/16.; }
float ggx(float nh,float a){ float a2=a*a,d=nh*nh*(a2-1.)+1.; return a2/(3.1416*d*d); }
float vis(float nl,float nv,float a){ float k=(a+1.)*(a+1.)/8.; return .25/((nl*(1.-k)+k)*(nv*(1.-k)+k)); }
vec3 env(vec3 r,float ro){ // soft studio: a big overhead box, a strip on the side, dark floor
  float u=dot(r,camUp),x=dot(r,camRight),z=-dot(r,fwd); float b=mix(.10,.55,ro);
  float top=smoothstep(.35-b,.85+b*.3,u), side=smoothstep(.55-b,.8+b*.3,-x)*smoothstep(-.9,-.1,u), strip=smoothstep(.75-b,.92+b*.2,x);
  return vec3(.05,.052,.058)+vec3(1.,.97,.93)*top*.95+vec3(.75,.85,1.)*side*.45+vec3(1.,.9,.8)*strip*.5; }
void main(){
  vec3 m=texture(tMask,U).rgb; vec3 rel=texture(tRel,U).rgb; vec2 c=U*cm;
  vec2 dt=texture(tDet,c/1.9).rg*2.-1., d2=texture(tDet,c/.62+.37).rg*2.-1.;
  vec2 g=slope(rel.rg)*relief+(dt*.42+d2*.16)*(1.-.75*m.g)*(1.-m.r)*relief+ridges(c,m)*(1.-m.r)*relief;
  vec3 N0=normalize(N),T0=normalize(T-N0*dot(T,N0)),B0=cross(N0,T0); vec3 n=normalize(N0-T0*g.x-B0*g.y);
  // diffuse light sees a softened normal: small bumps are washed out under the skin, red most
  vec3 nd=normalize(N0-(T0*g.x+B0*g.y)*.55);
  vec3 v=normalize(eye-P); float nv=max(dot(n,v),.02);
  float wet,cov; vec3 alb=inked(zoned(skin(U,m),U),U,wet,cov); float cav=clamp(.55+.9*(rel.b-.05),0.,1.);
  float sh=shadow(P+N0*.03);
  vec3 wrap=vec3(.22,.08,.05)*sss;
  #define DIF(L) max((vec3(dot(nd,L))+wrap)/(1.+wrap),0.)
  vec3 amb=mix(vec3(.08,.07,.068),vec3(.34,.35,.38),dot(nd,camUp)*.5+.5); vec3 aoC=pow(vec3(A),vec3(.75,1.05,1.15));
  vec3 D=Ck*DIF(Lk)*sh+Cf*DIF(Lf)*aoC+Cr*DIF(Lr)*aoC+amb*aoC*cav;
  // light passing through thin parts
  vec3 th=exp(-H*vec3(.95,3.1,4.6)); D+=(Cr*max(.25-dot(N0,Lr),0.)+Ck*max(.2-dot(N0,Lk),0.)*.6)*th*vec3(1.3,.8,.65)*sss*A;
  float ro=mix(mix(.46,.37,m.b*.5),.24,m.r)-.10*wet; ro=clamp(ro+.06*(1.-cav),.15,.8);
  vec3 S=vec3(0.); vec3 Ls[3]=vec3[3](Lk,Lf,Lr),Cs[3]=vec3[3](Ck*sh,Cf*A,Cr*A);
  for(int i=0;i<3;i++){ vec3 h=normalize(v+Ls[i]); float nl=max(dot(n,Ls[i]),0.),nh=max(dot(n,h),0.),F=.028+.972*pow(1.-max(dot(v,h),0.),5.);
    float a1=ro*ro+.03,a2=ro*ro*.42+.03; S+=Cs[i]*nl*F*(.72*ggx(nh,a1)*vis(nl,nv,a1)+.28*ggx(nh,a2)*vis(nl,nv,a2)); }
  float Fe=.028+max(1.-ro-.028,0.)*pow(1.-nv,5.); S+=env(reflect(-v,n),ro)*Fe*aoC*cav*mix(1.,1.9,m.r);
  S*=cav; float z=dot(P-eye,fwd); float fade=smoothstep(-3.9,-1.3,P.y);
  vec3 sa=sqrt(max(alb,1e-4)); if(look==0) S*=1.-.55*cov;
  oD=vec4(D*sa,z); oS=vec4(S,fade); oA=vec4(sa,1.); }`;

const FS_FLAT = COMMON + `
in vec3 P,N,T; in vec2 U; in float A,H; out vec4 o; uniform float paper;
void main(){ vec3 m=texture(tMask,U).rgb; vec2 g=slope(texture(tRel,U).rg); float w,c; vec3 a=skin(U,m);
  a=mix(a*(1.+clamp(dot(g,vec2(-.45,.6)),-.5,.5)*.55)*1.12,vec3(.985,.98,.97)-vec3(.05)*clamp(.5-texture(tRel,U).b,0.,1.)*2.,paper);
  a=inked(zoned(a,U),U,w,c); o=vec4(pow(clamp(a,0.,1.),vec3(1./2.2)),1.); }`;

const FS_DET = `precision highp float; in vec2 q; out vec4 o;
vec2 h2(vec2 p){ p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
float cell(vec2 p,float n){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),r=g+.15+.7*h2(mod(i+g,n))-f; float d=dot(r,r); if(d<a){b=a;a=d;}else if(d<b)b=d; } return sqrt(b)-sqrt(a); }
float H(vec2 p){ p=fract(p); float a=cell(p*18.,18.),b=cell(p*41.+.3,41.); vec2 i=floor(p*23.),f=fract(p*23.)-.2-.6*h2(mod(i,23.)+7.);
  return smoothstep(0.,.22,a)*.62+smoothstep(0.,.3,b)*.30-.55*exp(-dot(f,f)*70.); }
void main(){ float e=1./1024.,h=H(q); o=vec4(clamp(vec2(H(q+vec2(e,0.))-h,H(q+vec2(0.,e))-h)*6.+.5,0.,1.),h*.6+.35,1.); }`;

const FS_BLUR = `precision highp float; in vec2 q; out vec4 o; uniform sampler2D tD; uniform vec2 dir; uniform float us,proj,width; uniform vec4 K[17];
void main(){ vec2 uv=q*us; vec4 m=texture(tD,uv); if(m.a<=0.){ o=m; return; }
  vec2 s=dir*width*proj/m.a; vec3 c=m.rgb*K[0].rgb; for(int i=1;i<17;i++){ vec4 t=texture(tD,clamp(uv+s*K[i].a*us,vec2(0.),vec2(us)-.001)); float k=t.a<=0.?1.:clamp(abs(t.a-m.a)*3.2/max(width*4.,.02)-.25,0.,1.); c+=mix(t.rgb,m.rgb,k)*K[i].rgb; }
  o=vec4(c,m.a); }`;
const FS_OUT = `precision highp float; in vec2 q; out vec4 o; uniform sampler2D tD,tS,tA; uniform float us,exposure,aspect; uniform vec3 bg0,bg1;
vec3 tm(vec3 x){ x*=exposure; mat3 a=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777),b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); x=a*x; x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.432951)+.238081); return clamp(b*x,0.,1.); }
void main(){ vec2 uv=q*us; vec4 d=texture(tD,uv),s=texture(tS,uv),a=texture(tA,uv); vec2 p=(q-vec2(.46,.56))*vec2(aspect,1.);
  vec3 bg=mix(bg0,bg1,smoothstep(.05,.95,length(p))); vec3 c=pow(tm(d.rgb*a.rgb+s.rgb),vec3(1./2.2));
  float g=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))-.5; o=vec4(mix(bg,c,clamp(s.a,0.,1.)*clamp(a.a,0.,1.))+g/255.,1.); }`;

// Jimenez et al. separable skin profile
function kernel(n = 17) {
  const st = [.62, .42, .30], fo = [1, .37, .26], K = [], R = 3;
  const G = (v, r) => fo.map(f => { const x = r / (.001 + f); return Math.exp(-x * x / (2 * v)) / (2 * Math.PI * v); });
  const P = r => [[.1, .0484], [.118, .187], [.113, .567], [.358, 1.99], [.078, 7.41]].reduce((a, [w, v]) => G(v, r).map((g, i) => a[i] + w * g), [0, 0, 0]);
  for (let i = 0; i < n; i++) { const o = -R + 2 * R * i / (n - 1); K.push({ o: R * Math.sign(o) * o * o / (R * R) }); }
  const sum = [0, 0, 0]; K.forEach((k, i) => { const a = (i ? Math.abs(k.o - K[i - 1].o) : 0) + (i < n - 1 ? Math.abs(k.o - K[i + 1].o) : 0); k.t = P(k.o).map(x => x * a / 2); k.t.forEach((x, j) => sum[j] += x); });
  K.forEach(k => k.t = k.t.map((x, j) => x / sum[j])); const mid = K.splice(n >> 1, 1)[0]; K.unshift(mid);
  return K.map((k, i) => new THREE.Vector4(...k.t.map((x, j) => i ? x * st[j] : (1 - st[j]) + st[j] * x), k.o));
}

export class SkinView {
  constructor(renderer, surf, tex, pads, inkTex) {
    this.r = renderer; this.surf = surf;
    const v2 = new THREE.Vector2(...surf.cm);
    this.det = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    this.det.texture.anisotropy = 8;
    this.shared = {
      tAlb: { value: tex.albedo }, tRel: { value: tex.relief }, tMask: { value: tex.masks }, tInk: { value: inkTex }, tDet: { value: this.det.texture }, tZone: { value: tex.zones }, zones: { value: 0 }, cm: { value: v2 },
      tone: { value: .28 }, look: { value: 1 }, relief: { value: 1 }, pads: { value: pads.map(p => new THREE.Vector3(...p)) }
    };
    const raw = (vs, fs, u, x) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: u, blending: THREE.NoBlending, ...x });
    const V = () => ({ value: new THREE.Vector3() });
    this.sh = new THREE.WebGLRenderTarget(2048, 2048, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.sh.depthTexture = new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType);
    this.mSkin = raw(VS_SKIN, FS_SKIN, { ...this.shared, vp: { value: new THREE.Matrix4() }, eye: V(), fwd: V(), camUp: V(), camRight: V(), Lk: V(), Lf: V(), Lr: V(), Ck: V(), Cf: V(), Cr: V(), lightVP: { value: new THREE.Matrix4() }, tSh: { value: this.sh.depthTexture }, sss: { value: 1 } });
    this.mFlat = raw(VS_SKIN, FS_FLAT, { ...this.shared, vp: { value: new THREE.Matrix4() }, paper: { value: 0 } }, { depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    this.mFlat.vertexShader = VS_SKIN.replace('gl_Position=vp*vec4(position,1.)', 'gl_Position=vp*vec4(uv,0.,1.)');
    this.mEdge = raw('precision highp float; in vec3 position; uniform mat4 vp; void main(){ gl_Position=vp*vec4(position,1.); }', 'precision highp float; out vec4 o; uniform vec3 col; void main(){ o=vec4(col,1.); }', { vp: this.mFlat.uniforms.vp, col: { value: new THREE.Vector3(.36, .24, .30) } }, { depthTest: false });
    this.mDepth = raw('precision highp float; in vec3 position; uniform mat4 vp; void main(){ gl_Position=vp*vec4(position,1.); }', 'precision highp float; out vec4 o; void main(){ o=vec4(1.); }', { vp: this.mSkin.uniforms.lightVP }, { side: THREE.DoubleSide });
    this.mBlur = raw(VQ, FS_BLUR, { tD: { value: null }, dir: { value: new THREE.Vector2() }, us: { value: 1 }, proj: { value: 1 }, width: { value: .08 }, K: { value: kernel() } }, { depthTest: false, depthWrite: false });
    this.mOut = raw(VQ, FS_OUT, { tD: { value: null }, tS: { value: null }, tA: { value: null }, us: { value: 1 }, exposure: { value: .92 }, aspect: { value: 1 }, bg0: { value: new THREE.Vector3(.235, .215, .225) }, bg1: { value: new THREE.Vector3(.085, .075, .085) } }, { depthTest: false, depthWrite: false });
    const one = (g, m, C = THREE.Mesh) => { const s = new THREE.Scene(), o = new C(g, m); o.frustumCulled = false; s.add(o); return s; };
    this.sSkin = one(surf.geo, this.mSkin); this.sFlat = one(surf.geo, this.mFlat); this.sDepth = one(surf.geo, this.mDepth);
    const e = new Float32Array(surf.border.length * 3); surf.border.forEach((i, k) => { e[k * 3] = surf.uv[i * 2]; e[k * 3 + 1] = surf.uv[i * 2 + 1]; });
    this.sEdge = one(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(e, 3)), this.mEdge, THREE.LineSegments);
    this.sBlur = one(quad, this.mBlur); this.sOut = one(quad, this.mOut); this.cam = new THREE.Camera();
    this.light = .0; this.lcam = new THREE.OrthographicCamera(-16, 16, 16, -16, 1, 60);
    renderer.autoClear = false;
    renderer.setRenderTarget(this.det); renderer.render(one(quad, raw(VQ, FS_DET, {}, { depthTest: false, depthWrite: false })), this.cam); renderer.setRenderTarget(null);
  }
  resize(w, h) {
    if (this.w === w && this.h === h) return; this.w = w; this.h = h;
    [this.g, this.b1, this.b2].forEach(t => t && t.dispose());
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.g = new THREE.WebGLRenderTarget(w, h, { ...o, count: 3, samples: 4 }); this.b1 = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: false }); this.b2 = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: false });
  }
  draw3d(cam, rect, us) { // rect in device pixels, bottom-left origin; us = resolution scale while moving
    const r = this.r, u = this.mSkin.uniforms, e = cam.matrixWorld.elements, right = u.camRight.value.set(e[0], e[1], e[2]), up = u.camUp.value.set(e[4], e[5], e[6]), back = new THREE.Vector3(e[8], e[9], e[10]);
    u.fwd.value.copy(back).negate(); u.eye.value.setFromMatrixPosition(cam.matrixWorld); u.vp.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const dir = (a, el) => new THREE.Vector3().addScaledVector(right, Math.sin(a) * Math.cos(el)).addScaledVector(up, Math.sin(el)).addScaledVector(back, Math.cos(a) * Math.cos(el)).normalize();
    const a = this.light; u.Lk.value.copy(dir(a - .85, .62)); u.Lf.value.copy(dir(a + 1.0, .1)); u.Lr.value.copy(dir(a + 2.55, .38));
    u.Ck.value.set(2.45, 2.28, 2.08); u.Cf.value.set(.30, .35, .43); u.Cr.value.set(1.5, 1.38, 1.3);
    const L = this.lcam, c = this.surf.geo.boundingSphere.center; L.position.copy(c).addScaledVector(u.Lk.value, 30); L.up.set(.13, .99, .05); L.lookAt(c); L.updateMatrixWorld(); u.lightVP.value.multiplyMatrices(L.projectionMatrix, L.matrixWorldInverse);
    r.setRenderTarget(this.sh); r.clear(); r.render(this.sDepth, this.cam);
    const w = Math.max(1, Math.round(this.w * us)), h = Math.max(1, Math.round(this.h * us)), pass = (t, s) => { if (t) { t.viewport.set(0, 0, w, h); t.scissor.set(0, 0, w, h); t.scissorTest = true; } r.setRenderTarget(t); r.setClearColor(0, 0); if (t) r.clear(); r.render(s, this.cam); };
    pass(this.g, this.sSkin);
    const b = this.mBlur.uniforms, sx = w / this.w; b.us.value = sx; b.proj.value = cam.projectionMatrix.elements[5] * .5; b.width.value = Math.max(1e-4, .08 * u.sss.value);
    b.tD.value = this.g.textures[0]; b.dir.value.set(this.h / this.w, 0); pass(this.b1, this.sBlur); b.tD.value = this.b1.texture; b.dir.value.set(0, 1); pass(this.b2, this.sBlur);
    const o = this.mOut.uniforms; o.tD.value = this.b2.texture; o.tS.value = this.g.textures[1]; o.tA.value = this.g.textures[2]; o.us.value = sx; o.aspect.value = this.w / this.h;
    r.setRenderTarget(null); r.setViewport(...rect); r.setScissor(...rect); r.setScissorTest(true); r.render(this.sOut, this.cam);
  }
  draw2d(m, rect, col) { // m maps panel centimetres to clip space
    const r = this.r; this.mFlat.uniforms.vp.value.copy(m); r.setRenderTarget(null); r.setViewport(...rect); r.setScissor(...rect); r.setScissorTest(true);
    r.setClearColor(col, 1); r.clear(); r.render(this.sFlat, this.cam); r.render(this.sEdge, this.cam);
  }
}
