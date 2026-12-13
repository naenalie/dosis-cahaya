// GLSL ES 3.00 path tracer. It mirrors js/tracer-cpu.js line for line; spectra are carried
// as three vec4 (12 bands). Two entry points: SENSOR (one fluence sample per texel) and CAMERA.
export const VERT = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;

const COMMON = `
precision highp float; precision highp int;
#define PI 3.14159265358979
struct S { vec4 a; vec4 b; vec4 c; };
S sZ(){ return S(vec4(0.0),vec4(0.0),vec4(0.0)); }
S sAdd(S x,S y){ return S(x.a+y.a,x.b+y.b,x.c+y.c); }
S sMul(S x,S y){ return S(x.a*y.a,x.b*y.b,x.c*y.c); }
S sK(S x,float k){ return S(x.a*k,x.b*k,x.c*k); }
float sMax(S x){ vec4 m=max(max(x.a,x.b),x.c); return max(max(m.x,m.y),max(m.z,m.w)); }

uniform vec3 uRoom;            // W, H, D
uniform vec4 uWin;             // x0, x1, y0, y1 on z = 0
uniform vec4 uMat[48];         // 16 materials x 3 vec4
uniform int uNBox; uniform vec4 uBoxMin[12]; uniform vec4 uBoxMax[12]; // .w of min = material
uniform int uNCyl; uniform vec4 uCyl[2]; uniform vec4 uCylY[2];          // x,z,r,mat ; y0,y1
uniform int uNLum; uniform vec4 uLum[6]; uniform float uLumY; uniform float uLumArea;
uniform vec4 uLe[3]; uniform float uLumScale;
uniform int uDay;              // 0 dark, 1 clear window, 2 curtain
uniform vec3 uSunDir; uniform float uNorm;
uniform vec4 uDni[3]; uniform vec4 uDhi[3]; uniform vec4 uGround[3]; uniform vec4 uGlass[3]; uniform vec4 uCurt[3];
uniform float uWallEmit; uniform float uAlbedo; uniform int uMaxDepth; uniform uint uFrame;

S U(vec4 v[3]){ return S(v[0],v[1],v[2]); }
S mat(int i){ return S(uMat[i*3],uMat[i*3+1],uMat[i*3+2]); }

uint gS;
uint pcg(){ gS = gS*747796405u+2891336453u; uint w=((gS>>((gS>>28u)+4u))^gS)*277803737u; return (w>>22u)^w; }
float rnd(){ return float(pcg())*(1.0/4294967296.0); }

struct Hit { float t; vec3 n; int m; int kind; }; // kind 0 surface, 1 window, 2 lamp

Hit scene(vec3 o, vec3 d){
  Hit h; h.t=1e30; h.kind=0; h.m=0; h.n=vec3(0.0);
  vec3 tt = vec3(1e30);
  if(d.x>1e-9) tt.x=(uRoom.x-o.x)/d.x; else if(d.x<-1e-9) tt.x=-o.x/d.x;
  if(d.y>1e-9) tt.y=(uRoom.y-o.y)/d.y; else if(d.y<-1e-9) tt.y=-o.y/d.y;
  if(d.z>1e-9) tt.z=(uRoom.z-o.z)/d.z; else if(d.z<-1e-9) tt.z=-o.z/d.z;
  int ax = 0; float t = tt.x; if(tt.y<t){t=tt.y;ax=1;} if(tt.z<t){t=tt.z;ax=2;}
  h.t=t; vec3 p=o+d*t;
  if(ax==0){ h.n=vec3(-sign(d.x),0.0,0.0); h.m=0; }
  else if(ax==1){ h.n=vec3(0.0,-sign(d.y),0.0);
    if(d.y>0.0){ h.m=1;
      for(int i=0;i<6;i++){ if(i>=uNLum) break; vec4 L=uLum[i]; if(p.x>L.x&&p.x<L.y&&p.z>L.z&&p.z<L.w){h.kind=2;h.m=3;} }
    } else h.m=2; }
  else { h.n=vec3(0.0,0.0,-sign(d.z)); h.m=0;
    if(d.z<0.0 && p.x>uWin.x && p.x<uWin.y && p.y>uWin.z && p.y<uWin.w) h.kind=1; }
  for(int i=0;i<12;i++){ if(i>=uNBox) break;
    vec3 inv=1.0/d; vec3 a=(uBoxMin[i].xyz-o)*inv, b=(uBoxMax[i].xyz-o)*inv;
    vec3 lo=min(a,b), hi=max(a,b);
    float t0=max(max(lo.x,lo.y),lo.z), t1=min(min(hi.x,hi.y),hi.z);
    if(t0<=t1 && t0>1e-4 && t0<h.t){ h.t=t0; h.kind=0; h.m=int(uBoxMin[i].w);
      h.n = t0==lo.x ? vec3(-sign(d.x),0.0,0.0) : (t0==lo.y ? vec3(0.0,-sign(d.y),0.0) : vec3(0.0,0.0,-sign(d.z))); }
  }
  for(int i=0;i<2;i++){ if(i>=uNCyl) break;
    vec4 c=uCyl[i]; float ox=o.x-c.x, oz=o.z-c.y; float A=d.x*d.x+d.z*d.z; if(A<1e-12) continue;
    float B=ox*d.x+oz*d.z, C=ox*ox+oz*oz-c.z*c.z, D=B*B-A*C; if(D<0.0) continue;
    float t1=(-B-sqrt(D))/A; float y=o.y+d.y*t1;
    if(t1>1e-4 && t1<h.t && y>uCylY[i].x && y<uCylY[i].y){ h.t=t1; h.kind=0; h.m=int(c.w);
      h.n=vec3((ox+d.x*t1)/c.z,0.0,(oz+d.z*t1)/c.z); }
  }
  return h;
}
bool visible(vec3 p, vec3 q){ vec3 v=q-p; float l=length(v); Hit h=scene(p,v/l); return h.t>l-2e-3; }
bool sunVis(vec3 p){ if(uSunDir.z>=0.0) return false; Hit h=scene(p,uSunDir); return h.kind==1; }

float glassAng(float c){ float n=1.52; c=clamp(c,1e-4,1.0); float s=sqrt(max(0.0,1.0-c*c))/n, ct=sqrt(1.0-s*s);
  float rs=pow((c-n*ct)/(c+n*ct),2.0), rp=pow((ct-n*c)/(ct+n*c),2.0); float R=0.5*(rs+rp), R0=pow((n-1.0)/(n+1.0),2.0);
  return pow((1.0-R)/(1.0-R0),2.0); }
float cie(float y, float cg){ float cz=max(y,0.01); float g=acos(clamp(cg,-1.0,1.0));
  return (1.0-exp(-0.32/cz))*(1.0+10.0*(exp(-3.0*g)-exp(-3.0*PI/2.0))+0.45*cg*cg); }
S windowRad(vec3 d){
  if(uDay==0) return sZ();
  if(uDay==2) return U(uCurt);
  S L = d.y>0.0 ? sK(U(uDhi), cie(d.y,dot(d,uSunDir))/uNorm) : U(uGround);
  return sK(sMul(L,U(uGlass)), glassAng(-d.z));
}
vec3 cosHemi(vec3 n){ float u=rnd(), v=rnd(), r=sqrt(u), ph=2.0*PI*v;
  vec3 t = abs(n.x)>0.9 ? vec3(0.0,1.0,0.0) : vec3(1.0,0.0,0.0); vec3 b1=normalize(cross(n,t)), b2=cross(n,b1);
  return r*cos(ph)*b1 + r*sin(ph)*b2 + sqrt(max(0.0,1.0-u))*n; }
vec3 sphere(){ float z=1.0-2.0*rnd(), ph=2.0*PI*rnd(), s=sqrt(max(0.0,1.0-z*z)); return vec3(s*cos(ph),z,s*sin(ph)); }
vec3 lampPoint(int i){ vec4 L=uLum[i]; return vec3(mix(L.x,L.y,rnd()), uLumY-1e-4, mix(L.z,L.w,rnd())); }

S direct(vec3 x, vec3 n, S R, S thr){
  S acc=sZ(); S w=sMul(thr,R);
  for(int i=0;i<6;i++){ if(i>=uNLum||uLumScale==0.0) break;
    vec3 q=lampPoint(i); vec3 v=q-x; float d2=dot(v,v); vec3 l=v*inversesqrt(d2);
    float cx=dot(n,l), cl=l.y; if(cx<=0.0||cl<=0.0) continue; if(!visible(x,q)) continue;
    acc=sAdd(acc, sK(sMul(w,U(uLe)), uLumScale*cx*cl*uLumArea/d2/PI)); }
  if(uDay==1){ float c=dot(n,uSunDir); if(c>0.0 && sunVis(x))
    acc=sAdd(acc, sK(sMul(w,sMul(U(uDni),U(uGlass))), c*glassAng(-uSunDir.z)/PI)); }
  return acc;
}
S trace(vec3 o, vec3 d, bool cam){
  S acc=sZ(); S thr=S(vec4(1.0),vec4(1.0),vec4(1.0));
  for(int k=0;k<64;k++){ if(k>=uMaxDepth) break;
    Hit h=scene(o,d);
    if(h.kind==1){ acc=sAdd(acc,sMul(thr,windowRad(d))); break; }
    if(cam && k==0 && h.kind==2) acc=sAdd(acc, sK(U(uLe),uLumScale));
    vec3 x=o+d*h.t+h.n*1e-4;
    S R = uAlbedo>=0.0 ? S(vec4(uAlbedo),vec4(uAlbedo),vec4(uAlbedo)) : mat(h.m);
    if(uWallEmit>0.0) acc=sAdd(acc, sK(thr,uWallEmit));
    acc=sAdd(acc, direct(x,h.n,R,thr));
    thr=sMul(thr,R); float m=sMax(thr);
    if(m==0.0) break;
    if(k>=3){ float q=min(0.95,m); if(rnd()>q) break; thr=sK(thr,1.0/q); }
    d=cosHemi(h.n); o=x;
  }
  return acc;
}
void seed(){ gS = uint(gl_FragCoord.x)*1973u + uint(gl_FragCoord.y)*9277u + uFrame*26699u + 1u; pcg(); pcg(); }
`;

export const SENSOR = `#version 300 es
${COMMON}
uniform vec3 uPos;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
void main(){
  seed(); S E=sZ();
  for(int i=0;i<6;i++){ if(i>=uNLum||uLumScale==0.0) break;
    vec3 q=lampPoint(i); vec3 v=q-uPos; float d2=dot(v,v); float cl=v.y*inversesqrt(d2);
    if(cl<=0.0||!visible(uPos,q)) continue; E=sAdd(E, sK(U(uLe), uLumScale*cl*uLumArea/d2)); }
  E=sAdd(E, sK(trace(uPos,sphere(),false), 4.0*PI));
  o0=E.a; o1=E.b; o2=E.c;
}`;

export const CAMERA = `#version 300 es
${COMMON}
uniform sampler2D uPrev; uniform vec3 uEye; uniform mat3 uCam; uniform float uFov; uniform vec2 uRes;
uniform vec4 uCx[3]; uniform vec4 uCy[3]; uniform vec4 uCz[3];
out vec4 o;
float dotS(S x, S y){ return dot(x.a,y.a)+dot(x.b,y.b)+dot(x.c,y.c); }
void main(){
  seed();
  vec2 p=(gl_FragCoord.xy+vec2(rnd(),rnd()))/uRes*2.0-1.0; p.x*=uRes.x/uRes.y;
  vec3 d=normalize(uCam*vec3(p*uFov,-1.0));
  S L=trace(uEye,d,true);
  vec4 v=vec4(dotS(L,U(uCx)), dotS(L,U(uCy)), dotS(L,U(uCz)), L.a.y+L.a.z+L.a.w+L.b.x);
  o = texelFetch(uPrev, ivec2(gl_FragCoord.xy), 0) + v;
}`;

export const DISPLAY = `#version 300 es
precision highp float;
uniform sampler2D uAcc; uniform float uN; uniform float uExp; uniform int uView; uniform float uUvMax;
uniform vec3 uEye; uniform mat3 uCam; uniform float uFov; uniform vec2 uRes; uniform vec3 uMark[2];
out vec4 o;
vec3 srgb(vec3 c){ return mix(12.92*c, 1.055*pow(c,vec3(1.0/2.4))-0.055, step(0.0031308,c)); }
vec3 ramp(float t){ // own palette: ink blue -> violet -> warm yellow
  vec3 a=vec3(0.06,0.07,0.16), b=vec3(0.47,0.20,0.62), c=vec3(0.98,0.80,0.25);
  return t<0.5 ? mix(a,b,t*2.0) : mix(b,c,t*2.0-1.0); }
void main(){
  vec4 v=texelFetch(uAcc, ivec2(gl_FragCoord.xy), 0)/max(uN,1.0);
  vec3 col;
  if(uView==0){
    vec3 xyz=v.xyz*683.0*uExp;
    vec3 rgb=mat3(3.2406,-0.9689,0.0557,-1.5372,1.8758,-0.2040,-0.4986,0.0415,1.0570)*xyz;
    float Y=max(xyz.y,1e-6); rgb=max(rgb,0.0)*(1.0/(1.0+Y));
    col=srgb(clamp(rgb,0.0,1.0));
  } else col=srgb(ramp(clamp(sqrt(v.w/uUvMax),0.0,1.0)));
  vec2 p=gl_FragCoord.xy/uRes*2.0-1.0; p.x*=uRes.x/uRes.y; vec3 d=normalize(uCam*vec3(p*uFov,-1.0));
  for(int i=0;i<2;i++){ vec3 oc=uEye-uMark[i]; float b=dot(oc,d), c=dot(oc,oc)-0.0036, h=b*b-c;
    if(h>0.0 && -b-sqrt(h)>0.0){ float rim = sqrt(h)/0.06; col = rim<0.45 ? vec3(0.1) : (i==0 ? vec3(0.13,0.70,0.85) : vec3(0.96,0.45,0.10)); } }
  o=vec4(col,1.0);
}`;
