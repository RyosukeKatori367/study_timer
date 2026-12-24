// 新デザインの奥の世界（等高線の地形）・光・粒・ガラスの板を、1枚のキャンバスに描く。カメラとスローモーションもここ。
// ガラスは、奥の絵を曲げた位置で計算し直すだけ（写し取りをしない）ので、iPhone でも軽い。

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const TAU = Math.PI * 2;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** ばねで目標へ行く動き（0→1、行き過ぎて戻る）。w＝速さ、z＝止まりやすさ */
export const spr = (t: number, w = 11, z = 0.62) => {
  if (t <= 0) return 0;
  const d = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t));
};
/** 端末が「動きを減らす」設定なら止める。本人が「動かす」を選んだら動かす */
export const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export let still = calm;
const MOVE = 'studytimer:neoMove';
/** 「動きを減らす」設定の端末で、前に「動かす」を選んでいたか（null＝まだ選んでいない） */
export const savedMove = (): boolean | null => {
  try {
    const v = localStorage.getItem(MOVE);
    return v === null ? null : v === '1';
  } catch {
    return null;
  }
};
export const setStill = (v: boolean, keep = true) => {
  still = v;
  document.documentElement.toggleAttribute('data-neo-move', !v);
  if (keep)
    try {
      localStorage.setItem(MOVE, v ? '0' : '1');
    } catch {
      /* 覚えられない端末 */
    }
};

/** ガラスの板。kind 0 角丸／1 六角／2 輪／3 花びら（根もと p1,p2）／4 葉。b＝ぼけ（px） */
export interface Pane {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  a: number;
  hot?: number;
  kind?: number;
  p1?: number;
  p2?: number;
  rot?: number;
  b?: number;
}
export interface Look {
  hue: number;
  sat: number;
  light: boolean;
  frost: number;
  bend: number;
  lines: number;
  slow: number;
  blur: number;
}
export const LOOK0: Look = { hue: 170, sat: 0.55, light: false, frost: 0.8, bend: 1, lines: 1, slow: 0.38, blur: 1 };

const MAXP = 18,
  MAXM = 150;
const VS = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;
const FS = `#version 300 es
precision highp float;
uniform vec2 R; uniform float D;
uniform vec4 Cam;            // カメラ x,y,拡大,かたむき
uniform vec4 Fi;             // 線の濃さ, 見えている半径, ぼけ, 色ずれ
uniform vec4 Mb;             // 動きの向き x,y, ぶれの長さ, 光の量
uniform vec4 Pk;             // 玉 x,y（世界）, 引いた強さ, 光った瞬間
uniform vec4 Wl;             // 井戸 x,y（世界）, 深さ, 軌跡の濃さ
uniform vec4 Wv[4];          // 波 x,y,半径,強さ
uniform vec4 Si[4];          // くぼ地 x,y,広さ,深さ
uniform vec3 C0, C1, Cl, Ct, Cg, Ck;  // 地, 地の明るい所, 線, 光, ガラスの色, 影
uniform vec4 Gl;             // ガラスの濃さ, 曲げ, くもり, ふち
uniform float Dk;            // ふちの内側の影（明るい見た目のとき）
uniform vec4 Qt[3]; uniform vec3 Qa; // 文字の後ろ：線が引っこむ所
uniform int N; uniform float K; uniform vec4 A[${MAXP}], B[${MAXP}], C[${MAXP}];
out vec4 O;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 gr(vec2 i){ float a=6.2831853*hash(i); return vec2(cos(a),sin(a)); }
float gn(vec2 p){ vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(dot(gr(i),f),dot(gr(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(gr(i+vec2(0,1)),f-vec2(0,1)),dot(gr(i+1.),f-1.),u.x),u.y); }
float seg(vec2 p,vec2 a,vec2 b,out float h){ vec2 q=b-a; h=clamp(dot(p-a,q)/max(dot(q,q),1e-3),0.,1.); return length(p-a-q*h); }
float quiet(vec2 p){ float k=1.; for(int i=0;i<3;i++){ vec2 d=max(abs(p-Qt[i].xy)-Qt[i].zw,0.); k*=1.-Qa[i]*exp(-dot(d,d)/520.); } return k; }
float land(vec2 p){ // 地形の高さ
  float h=gn(p/430.)*1.25+gn(p/168.+9.7)*.30,k;
  for(int i=0;i<4;i++){ vec2 d=p-Si[i].xy; h-=Si[i].w*exp(-dot(d,d)/(Si[i].z*Si[i].z)); }
  float s=seg(p,Wl.xy,Pk.xy,k); h-=Wl.z*exp(-dot(p-Wl.xy,p-Wl.xy)/9000.)+Pk.z*1.15*exp(-s*s/4600.);
  return h;
}
vec3 scene(vec2 sp,float soft,vec2 fr){
  float cs=cos(Cam.w),sn=sin(Cam.w); vec2 q=(sp-R*.5)/Cam.z; q=vec2(cs*q.x-sn*q.y,sn*q.x+cs*q.y)+Cam.xy; float wl=0.;
  for(int i=0;i<4;i++) if(Wv[i].w>.002){ vec2 d=q-Wv[i].xy; float r=length(d)+1e-3,x=(r-Wv[i].z)/(16.+Wv[i].z*.07),e=exp(-x*x); q-=d/r*e*Wv[i].w*22.; wl+=e*Wv[i].w; }
  float v=land(q)*8.; vec2 g=vec2(dFdx(v),dFdy(v))*D; float gl=length(g)+1e-5; vec2 n=g/gl;
  float w=.60+soft+Mb.z*abs(dot(n,Mb.xy)),ca=Fi.w+dot(fr,n); // 動いた向きと直角の線だけがぶれる
  vec3 ds=abs(fract(v+vec3(-1.,0.,1.)*ca*gl+.5)-.5)/gl; vec3 ln=exp(-ds*ds/(w*w))*(.66/(w+.06))*smoothstep(.62,.18,gl);
  float idx=1.-smoothstep(.10,.16,abs(fract(v/5.+.1)-.1)); float hu=quiet(sp); ln*=(.55+.75*idx)*hu;
  float dw=length(q-Wl.xy),dp=length(q-Pk.xy),near=min(dw,dp)*Cam.z,mask=smoothstep(Fi.y,Fi.y*.25,near);
  float lit=exp(-near/(90.+90.*Pk.z))*(.30+Pk.z)+wl*.9;
  vec3 bg=mix(C0,C1,clamp(.5-gn(sp/520.+3.1)*.55+lit*.25*Mb.w,0.,1.));
  bg+=Ct*(exp(-near*near/26000.)*(.030*Pk.z+Pk.w*.16)+wl*.035)*Mb.w;
  vec3 c=mix(bg,mix(Cl,Ct,clamp(lit*.8,0.,1.)),clamp(ln*Fi.x*mask*(.62+lit*1.3),0.,1.));
  if(Wl.w>.003){ float h; float d=seg(q,Wl.xy,Pk.xy,h)*Cam.z; c+=Ct*Wl.w*Mb.w*h*(exp(-d*d/7.)*.85+exp(-d/20.)*.22); }
  return c;
}
float box(vec2 p,vec2 b,float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float sdn(int i,vec2 p){
  vec4 a=A[i],b=B[i]; int k=int(b.w+.5);
  if(k==3){ float h; float d=seg(p,C[i].xy,a.xy,h); return d-mix(b.x,a.z,smoothstep(0.,1.,h)); }
  vec2 q=p-a.xy; if(k==2) return abs(length(q)-a.z)-a.w;
  float t=C[i].z; if(t!=0.) q=vec2(cos(t)*q.x+sin(t)*q.y,-sin(t)*q.x+cos(t)*q.y);
  if(k==1){ const vec3 m=vec3(-.8660254,.5,.57735027); float ap=a.z*.8660254-b.x; q=abs(q); q-=2.*min(dot(m.xy,q),0.)*m.xy; q-=vec2(clamp(q.x,-m.z*ap,m.z*ap),ap); return length(q)*sign(q.y)-b.x; }
  float r=min(b.x,min(a.z,a.w)); if(k==4) r=q.x*q.y>0.?r:min(r,5.); return box(q,a.zw,r);
}
float smin(float a,float b){ float h=max(K-abs(a-b),0.)/max(K,.01); return min(a,b)-h*h*K*.25; }
float U(vec2 p){ float d=1e4; for(int i=0;i<N;i++) d=smin(d,sdn(i,p)); return d; }
void main(){
  vec2 sp=vec2(gl_FragCoord.x,R.y*D-gl_FragCoord.y)/D,n=vec2(0.,-1.); float d=1e4,al=0.,hot=0.,bl=0.,ws=1e-6;
  for(int i=0;i<N;i++){ float s=sdn(i,sp),w=exp(-max(s,0.)/5.)+1e-6; al+=w*B[i].y; hot+=w*B[i].z; bl+=w*C[i].w; ws+=w; d=smin(d,s); }
  al/=ws; hot/=ws; bl/=ws; float ins=bl>.1?smoothstep(bl,-bl,d):clamp(.5-d*D,0.,1.),f=0.;
  if(d<2.+bl*2.){ vec2 e=vec2(.7,0.); vec2 g=vec2(U(sp+e.xy)-U(sp-e.xy),U(sp+e.yx)-U(sp-e.yx)); n=dot(g,g)<1e-5?n:normalize(g); f=clamp(1.+d/17.,0.,1.); }
  float bend=f*f*f*Gl.y*30.*ins*al; vec3 c=scene(sp+n*bend,Fi.z+Gl.z*(1.-f*.75)*ins*al*2.2,n*bend*.055);
  if(N>0){ float s2=U(sp-vec2(0.,9.)); c=mix(c,Ck,mix(.34,.17,step(.01,Dk))*exp(-max(s2,0.)*max(s2,0.)/520.)*(1.-ins)*al); }
  float l1=max(dot(n,vec2(-.50,-.866)),0.),l2=max(dot(n,vec2(.50,.866)),0.),e=d+.85,rim=exp(-e*e*1.7/(1.+bl*bl))/(1.+bl*.75);
  vec3 g=mix(c,Cg,Gl.x*(1.+.35*f*f)+hot*.20); g=mix(g,Ck,Dk*(pow(f,2.5)*.55+.45*exp(-(d+4.2)*(d+4.2)/7.))*(.55+.45*(l1+l2))); g+=Gl.w*(rim*(.13+pow(l1,2.6)*.95+pow(l2,3.2)*.62)+pow(f,4.)*(.05+.10*l1+.07*l2));
  c=mix(c,g,ins*al); c+=(hash(gl_FragCoord.xy)-.5)/255.;
  O=vec4(pow(max(c,0.),vec3(1./2.2)),1.);
}`;
const VP = `#version 300 es
in vec4 a; in float b; uniform vec2 R; uniform float D; out float s; out float al;
void main(){ gl_Position=vec4(a.x/R.x*2.-1.,1.-a.y/R.y*2.,0.,1.); gl_PointSize=max(1.,a.z*D); s=a.w; al=b; }`;
const FP = `#version 300 es
precision highp float; in float s; in float al; uniform vec3 Ct; out vec4 O;
void main(){ vec2 p=gl_PointCoord*2.-1.; float r=length(p),e=mix(.30,.02,s),v=smoothstep(1.,1.-e,r)*mix(1.,.72+.5*smoothstep(.55,.95,r),s); O=vec4(pow(Ct*al*v,vec3(1./2.2)),0.); }`;

/** 色あいと明るさから、使う色をまとめて作る（明るさは固定なので、色を変えても読みやすさが変わらない） */
function lch(l: number, c: number, h: number): number[] {
  for (; ; c *= 0.9) {
    const a = c * Math.cos((h * Math.PI) / 180),
      b = c * Math.sin((h * Math.PI) / 180),
      x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
      y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
      z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const o = [
      4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
      -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
      -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
    ];
    if (c < 0.002 || o.every((v) => v >= -0.0005 && v <= 1.0005)) return o.map((v) => clamp(v));
  }
}
export const hex = (o: number[]) =>
  '#' +
  o
    .map((v) =>
      Math.round(255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const css = (o: number[]) => `rgb(${o.map((v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))).join(' ')})`;

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  z: number;
  a: number;
  life: number;
}
export type Tick = (dt: number, now: number) => boolean | void;

export class World {
  cv: HTMLCanvasElement;
  gl: WebGL2RenderingContext | null;
  W = 390;
  H = 700;
  D = 2;
  ok = false;
  cam = { x: 0, y: 0, z: 1, r: 0 };
  vel = { x: 0, y: 0 };
  puck = { x: 0, y: 0 };
  well = { x: 0, y: 0 };
  pull = 0;
  flash = 0;
  trail = 0;
  depth = 0;
  lines = 0;
  linesTo = 0;
  reveal = 60;
  revealTo = 60;
  soft = 0;
  softTo = 0;
  ca = 0;
  streak = 0;
  sites = [
    [0, 0, 190, 0.0],
    [0, 0, 1, 0],
    [0, 0, 1, 0],
    [0, 0, 1, 0],
  ];
  waves: { x: number; y: number; r: number; a: number; v: number }[] = [];
  motes: Mote[] = [];
  ts = 1;
  goo = 0;
  look: Look = { ...LOOK0 };
  pal: Record<string, number[]> = {};
  /** 画面に出すガラス（毎フレーム集める） */
  collect = new Set<() => Pane[]>();
  quiet: { x: number; y: number; w: number; h: number; a: number }[] = [];
  ticks = new Set<Tick>();
  fps = 0;
  frames = 0;
  hold = false;
  onError: (e: unknown) => void = (e) => {
    throw e;
  };
  private p1!: WebGLProgram;
  private p2!: WebGLProgram;
  private U: Record<string, WebGLUniformLocation> = {};
  private V: Record<string, WebGLUniformLocation> = {};
  private q!: WebGLBuffer;
  private mb!: WebGLBuffer;
  private raf = 0;
  private last = 0;
  private gaps: number[] = [];
  private vao: WebGLVertexArrayObject[] = [];
  constructor(cv: HTMLCanvasElement) {
    this.cv = cv;
    this.gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.paint();
    if (this.gl) {
      try {
        this.init();
        this.ok = true;
      } catch (e) {
        console.error(e);
      }
      cv.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.ok = false;
      });
      cv.addEventListener('webglcontextrestored', () => {
        this.init();
        this.ok = true;
        this.wake();
      });
    }
  }
  private init() {
    const gl = this.gl!;
    const mk = (v: string, f: string, u: Record<string, WebGLUniformLocation>) => {
      const p = gl.createProgram()!;
      for (const [t, s] of [
        [gl.VERTEX_SHADER, v],
        [gl.FRAGMENT_SHADER, f],
      ] as [number, string][]) {
        const o = gl.createShader(t)!;
        gl.shaderSource(o, s);
        gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) || 'shader');
        gl.attachShader(p, o);
      }
      gl.bindAttribLocation(p, 0, 'a');
      gl.bindAttribLocation(p, 1, 'b');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
      for (let i = 0, c = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < c; i++) {
        const n = gl.getActiveUniform(p, i)!.name;
        u[n.replace('[0]', '')] = gl.getUniformLocation(p, n)!;
      }
      return p;
    };
    this.p1 = mk(VS, FS, this.U);
    this.p2 = mk(VP, FP, this.V);
    this.vao = [gl.createVertexArray()!, gl.createVertexArray()!];
    gl.bindVertexArray(this.vao[0]);
    this.q = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.q);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(this.vao[1]);
    this.mb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.mb);
    gl.bufferData(gl.ARRAY_BUFFER, MAXM * 20, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16);
  }
  /** 見た目の色を作り直す */
  paint() {
    const L = this.look,
      h = L.hue,
      s = L.sat,
      w = L.light;
    this.pal = w
      ? {
          bg: lch(0.835, 0.008 * s, h),
          up: lch(0.9, 0.006 * s, h),
          line: lch(0.64, 0.03 * s, h),
          lit: lch(0.995, 0.01 * s, 100),
          glass: lch(0.985, 0.004, h),
          shade: lch(0.52, 0.02 * s, h),
          ink: lch(0.24, 0.018 * s, h),
          sub: lch(0.4, 0.022 * s, h),
          pad: lch(0.24, 0.012 * s, h),
          arrow: lch(0.97, 0.01, 100),
          well: lch(0.77, 0.01 * s, h),
          band: lch(0.6, 0.02 * s, h),
          acc: lch(0.45, 0.09 * s, h),
        }
      : {
          bg: lch(0.135, 0.012 * s, h),
          up: lch(0.205, 0.03 * s, h),
          line: lch(0.6, 0.07 * s, h),
          lit: lch(0.965, 0.03 * s, 105),
          glass: lch(0.8, 0.03 * s, h),
          shade: lch(0.05, 0.01, h),
          ink: lch(0.965, 0.012 * s, 105),
          sub: lch(0.78, 0.024 * s, h),
          pad: lch(0.965, 0.01 * s, 105),
          arrow: lch(0.21, 0.012 * s, h),
          well: lch(0.275, 0.014 * s, h),
          band: lch(0.46, 0.02 * s, h),
          acc: lch(0.9, 0.1 * s, 105),
        };
    this.pal.pane = this.pal.bg.map((v, i) => lerp(v, this.pal.glass[i], w ? 0.22 : 0.036));
    const st = document.documentElement.style;
    for (const k in this.pal) st.setProperty('--n-' + k, css(this.pal[k]));
    this.wake();
  }
  size(w: number, h: number) {
    this.W = w;
    this.H = h;
    this.draw();
    this.wake();
  }
  /** 世界の点 → 画面の点 */
  toScreen(x: number, y: number) {
    const c = this.cam,
      dx = x - c.x,
      dy = y - c.y,
      cs = Math.cos(c.r),
      sn = Math.sin(c.r);
    return { x: this.W / 2 + (cs * dx + sn * dy) * c.z, y: this.H / 2 + (-sn * dx + cs * dy) * c.z };
  }
  /** 画面の (sx, sy) に世界の (x, y) が来るカメラの位置（拡大1・かたむき0） */
  camFor(x: number, y: number, sx: number, sy: number) {
    return { x: x - (sx - this.W / 2), y: y - (sy - this.H / 2) };
  }
  wave(x: number, y: number, a = 1, v = 2400) {
    this.waves.push({ x, y, r: 0, a, v });
    if (this.waves.length > 4) this.waves.shift();
    this.wake();
  }
  burst(x: number, y: number, ux: number, uy: number, power: number) {
    const m = this.motes;
    const add = (o: Partial<Mote>) => {
      if (m.length >= MAXM) m.shift();
      m.push({ x, y, vx: 0, vy: 0, r: 2, z: 1, a: 1, life: 1, ...o });
    };
    for (let i = 0; i < 74; i++) {
      const t = Math.atan2(uy, ux) + (Math.random() + Math.random() - 1) * 1.15,
        v = (260 + Math.random() ** 2 * 2900) * (0.8 + power * 0.4),
        z = i % 5 === 0 ? 1.5 + Math.random() * 1.5 : 0.62 + Math.random() * 0.66;
      add({
        x: x + Math.cos(t) * 30,
        y: y + Math.sin(t) * 30,
        vx: Math.cos(t) * v,
        vy: Math.sin(t) * v,
        r: 0.7 + Math.random() ** 2 * 3.4,
        z,
        a: 0.5 + Math.random() * 0.8,
      });
    }
    for (let i = 0; i < 46; i++) {
      const t = Math.random() * TAU,
        q = 40 + Math.random() * 230,
        z = i % 4 === 0 ? 1.7 + Math.random() * 1.8 : 0.5 + Math.random() * 0.8;
      add({
        x: x + Math.cos(t) * q,
        y: y + Math.sin(t) * q,
        vx: ux * 240 * Math.random() + Math.cos(t) * 170,
        vy: uy * 240 * Math.random() + Math.sin(t) * 170,
        r: 0.6 + Math.random() * 1.8,
        z,
        a: 0.3 + Math.random() * 0.5,
      });
    }
  }
  add(t: Tick) {
    this.ticks.add(t);
    this.wake();
    return () => {
      this.ticks.delete(t);
    };
  }
  wake = () => {
    if (!this.raf && !this.hold) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  };
  private frame = (t: number) => {
    this.raf = 0;
    try {
      this.run(t);
    } catch (e) {
      this.hold = true;
      this.onError(e);
    }
  };
  private run(t: number) {
    const gap = t - this.last;
    this.last = t;
    const go = this.step(clamp(gap / 1000, 0.001, 0.034));
    if (gap > 3 && gap < 120) {
      this.gaps.push(gap);
      if (this.gaps.length > 40) this.gaps.shift();
      this.fps = Math.round((1000 * this.gaps.length) / this.gaps.reduce((a, b) => a + b, 0));
    }
    this.draw(go);
    if (go && !this.raf && !this.hold) this.raf = requestAnimationFrame(this.frame);
  }
  /** 旧デザインに戻すとき：止めて、描くための場所を返す */
  destroy() {
    this.hold = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ticks.clear();
    this.collect.clear();
    this.ok = false;
    const st = document.documentElement.style;
    for (const k in this.pal) st.removeProperty('--n-' + k);
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  /** 1こま進める。まだ動いていれば true */
  step(dt: number): boolean {
    let go = false;
    const now = performance.now(),
      px = this.cam.x,
      py = this.cam.y;
    for (const f of [...this.ticks]) if (f(dt, now)) go = true;
    const ease = (k: 'lines' | 'reveal' | 'soft', to: number, sp: number, eps: number) => {
      const v = this[k],
        n = v + (to - v) * (1 - Math.exp(-dt * sp));
      if (Math.abs(to - n) < eps) this[k] = to;
      else {
        this[k] = n;
        go = true;
      }
    };
    ease('lines', this.linesTo, 7, 0.004);
    ease('reveal', this.revealTo, 7, 1);
    ease('soft', this.softTo, 9, 0.02);
    const sd = dt * this.ts;
    for (const w of this.waves) {
      w.r += w.v * sd;
      w.v *= Math.exp(-sd * 1.1);
      w.a *= Math.exp(-sd * 2.2 - w.r * 0.00002);
    }
    this.waves = this.waves.filter((w) => w.a > 0.012 && w.r < 2600);
    for (const m of this.motes) {
      m.x += m.vx * sd;
      m.y += m.vy * sd;
      const k = Math.exp(-sd * 2.1);
      m.vx *= k;
      m.vy *= k;
      m.life -= sd * 0.62;
    }
    this.motes = this.motes.filter((m) => m.life > 0);
    this.flash *= Math.exp(-sd * 9 - dt * 0.5);
    if (this.flash < 0.004) this.flash = 0;
    this.vel.x += ((this.cam.x - px) / dt - this.vel.x) * 0.5;
    this.vel.y += ((this.cam.y - py) / dt - this.vel.y) * 0.5;
    const sp = Math.hypot(this.vel.x, this.vel.y) * this.cam.z;
    this.streak = sp > 60 ? clamp((sp - 60) / 60, 0, 34) : 0;
    if (sp > 20) go = true;
    else this.vel.x = this.vel.y = 0;
    if (this.waves.length || this.motes.length || this.flash) go = true;
    return go;
  }
  draw(moving = false) {
    if (!this.ok || !this.gl) return;
    const gl = this.gl,
      L = this.look,
      P = this.pal,
      dpr = window.devicePixelRatio || 1,
      D = (this.D = Math.min(dpr, moving ? 2 : 3)),
      w = Math.round(this.W * D),
      h = Math.round(this.H * D);
    if (this.cv.width !== w || this.cv.height !== h) {
      this.cv.width = w;
      this.cv.height = h;
    }
    const U = this.U,
      n: Pane[] = [];
    for (const c of this.collect) n.push(...c());
    const S = n.filter((p) => p.a > 0.004 && p.w > 0.5).slice(-MAXP),
      A = new Float32Array(MAXP * 4),
      B = new Float32Array(MAXP * 4),
      C = new Float32Array(MAXP * 4);
    S.forEach((p, i) => {
      A.set([p.x, p.y, p.w, p.h], i * 4);
      B.set([p.r, clamp(p.a), p.hot || 0, p.kind || 0], i * 4);
      C.set([p.p1 || 0, p.p2 || 0, p.rot || 0, p.b || 0], i * 4);
    });
    const wv = new Float32Array(16),
      si = new Float32Array(16);
    this.waves.forEach((q, i) => wv.set([q.x, q.y, q.r, q.a], i * 4));
    this.sites.forEach((q, i) => si.set(q, i * 4));
    const sp = Math.hypot(this.vel.x, this.vel.y) || 1,
      cs = Math.cos(this.cam.r),
      sn = Math.sin(this.cam.r),
      vx = (cs * this.vel.x + sn * this.vel.y) / sp,
      vy = (-sn * this.vel.x + cs * this.vel.y) / sp;
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(this.p1);
    gl.bindVertexArray(this.vao[0]);
    gl.uniform2f(U.R, this.W, this.H);
    gl.uniform1f(U.D, h / this.H);
    gl.uniform4f(U.Cam, this.cam.x, this.cam.y, this.cam.z, this.cam.r);
    gl.uniform4f(U.Fi, this.lines * L.lines * (L.light ? 0.85 : 0.52), this.reveal, this.soft * L.blur, this.ca);
    gl.uniform4f(U.Mb, vx, vy, this.streak, L.light ? 0.25 : 1);
    gl.uniform4f(U.Pk, this.puck.x, this.puck.y, this.pull, this.flash);
    gl.uniform4f(U.Wl, this.well.x, this.well.y, this.depth, this.trail);
    gl.uniform4fv(U.Wv, wv);
    gl.uniform4fv(U.Si, si);
    for (const [k, v] of [
      ['C0', P.bg],
      ['C1', P.up],
      ['Cl', P.line],
      ['Ct', P.lit],
      ['Cg', P.glass],
      ['Ck', P.shade],
    ] as [string, number[]][])
      gl.uniform3fv(U[k], v);
    gl.uniform4f(U.Gl, L.light ? 0.2 : 0.085, L.bend, L.frost, L.light ? 1.15 : 0.42);
    gl.uniform1f(U.Dk, L.light ? 0.34 : 0);
    const qt = new Float32Array(12),
      qa = new Float32Array(3);
    this.quiet.slice(0, 3).forEach((q, i) => {
      qt.set([q.x, q.y, q.w, q.h], i * 4);
      qa[i] = q.a;
    });
    gl.uniform4fv(U.Qt, qt);
    gl.uniform3fv(U.Qa, qa);
    gl.uniform1i(U.N, S.length);
    gl.uniform1f(U.K, this.goo);
    gl.uniform4fv(U.A, A);
    gl.uniform4fv(U.B, B);
    gl.uniform4fv(U.C, C);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.motes.length) {
      // 粒：ピントの面から離れるほど、大きくぼける（明るい見た目では、すりガラスの粒のように少し暗くする）
      const m = new Float32Array(MAXM * 5);
      let k = 0;
      for (const o of this.motes) {
        const dx = (o.x - this.cam.x) * o.z,
          dy = (o.y - this.cam.y) * o.z,
          X = this.W / 2 + (cs * dx + sn * dy) * this.cam.z,
          Y = this.H / 2 + (-sn * dx + cs * dy) * this.cam.z,
          r = o.r * this.cam.z * o.z * 0.8,
          bl = Math.abs(o.z - 1) * 9 * this.cam.z,
          s = r + bl;
        if (X < -90 || Y < -90 || X > this.W + 90 || Y > this.H + 90) continue;
        m.set([X, Y, Math.min(170, s * 2), bl / (s + 0.01), o.a * Math.min(1, o.life * 2.2) * (r / s) ** 1.35 * 0.85], k++ * 5);
      }
      gl.useProgram(this.p2);
      gl.bindVertexArray(this.vao[1]);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.mb);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, m);
      gl.enable(gl.BLEND);
      if (L.light) gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR);
      else gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniform2f(this.V.R, this.W, this.H);
      gl.uniform1f(this.V.D, h / this.H);
      gl.uniform3fv(this.V.Ct, L.light ? [0.05, 0.045, 0.05] : P.lit);
      gl.drawArrays(gl.POINTS, 0, k);
    }
    this.frames++;
  }
}
