// Three.js meshes are built ahead of time. Only transforms and the material need to run here.
import { Matrix4 } from 'three/src/math/Matrix4.js';
const assets = MODELS;
const vertex = `#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
layout(location=2) in float kind;
uniform mat4 view;
uniform mat4 projection;
out vec3 localPos;
out vec3 N;
out vec3 eye;
flat out int material;
void main(){
  localPos=pos/8192.;
  vec4 p=view*vec4(localPos,1.);
  gl_Position=projection*p;
  N=normalize(mat3(view)*normal);
  eye=-p.xyz;
  material=int(round(kind/8192.));
}`;
const fragment = `#version 300 es
precision highp float;
in vec3 localPos;
in vec3 N;
in vec3 eye;
flat in int material;
uniform vec3 light;
uniform bool amber;
uniform float signY;
uniform float reveal;
out vec4 outColor;
float stripe(float v,float center,float width){
  float t=(v-center)/width;
  return exp(-t*t);
}
void main(){
  vec3 n=normalize(N),e=normalize(eye),l=normalize(light);
  vec3 r=reflect(-e,n);
  float facing=max(dot(n,e),0.);
  float rim=pow(1.-facing,3.);
  vec2 p=localPos.xy*signY;
  float y=p.y;
  vec3 tint=amber?vec3(1.,.51,.055):vec3(.035,.72,.98);
  vec3 lit=amber?vec3(1.,.875,.54):vec3(.64,1.,1.);
  vec3 dark=amber?vec3(.33,.096,.018):vec3(.012,.13,.255);
  float band = r.x*.56+r.y*.7+.21*p.x+.22*p.y;
  float panel = stripe(band,.53,.17)+.7*stripe(band,-.55,.085)+.75*stripe(band,-.84,.045);
  float spec=.85*pow(max(0.,dot(r,l)),16.)+.6*pow(max(0.,dot(r,normalize(vec3(.94,-.48,.65)))),28.);
  float diffuse=max(0.,dot(l,n));
  float across=p.y-p.x*.48+light.x*.24;
  float brush=stripe(across,.72,.12)+.33*stripe(across,-.57,.14);
  vec3 c;
  if(material==0){
    c=mix(vec3(.019,.052,.09),dark,.38)+(.12*diffuse+.6*panel)*mix(tint,vec3(.86,.95,1.),.69);
    c+=rim*.48*lit+spec*.9;
    c+=stripe(localPos.z,-.27,.013)*tint*.66;
    c+=stripe(localPos.z,-.018,.012)*lit*.25;
  }else if(material==1){
    c=lit*.70+tint*.49;
  }else if(material==2){
    c=dark*(.25+.8*diffuse)+tint*.22*panel+spec*.44;
  }else{
    vec3 base=mix(amber?vec3(.99,.40,.023):vec3(.038,.57,.97),lit,clamp(.24+.54*y-.2*p.x,.0,1.));
    float face=1.-smoothstep(.974,.999,abs(localPos.z/.142));
    c=base*(.79+.2*diffuse)+brush*.19*lit;
    c+=.09*tint+.28*spec;
    c+=vec3(.115)*smoothstep(.005,.04,across-.20);
    c=mix(c,mix(dark,lit,.28+diffuse*.62)+.25*panel+spec*.75,face*.76);
  }
  float sweep = stripe(across, mix(-1.38,1.42,reveal), .15);
  float glint = stripe(across, mix(-1.38,1.42,reveal), .038);
  c += lit * (sweep*.23 + glint*.30) * (.28 + facing*.72);
  c += lit * rim * .22 * reveal;
  outColor=vec4(clamp(c,0.,1.),1.);
}`;
function bytes(source) {
  return Uint8Array.from(atob(source), (v) => v.charCodeAt(0));
}
function init(canvas, id) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: 'low-power',
    preserveDrawingBuffer: true,
  });
  if (!gl) return;
  const program = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error('material');
    gl.attachShader(program, sh);
    gl.deleteShader(sh);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('program');
  gl.useProgram(program);
  const [positions, indices] = assets[id].map(bytes);
  for (const [type, data] of [
    [gl.ARRAY_BUFFER, positions],
    [gl.ELEMENT_ARRAY_BUFFER, indices],
  ]) {
    gl.bindBuffer(type, gl.createBuffer());
    gl.bufferData(type, data, gl.STATIC_DRAW);
  }
  for (const [loc, length, offset] of [
    [0, 3, 0],
    [1, 3, 6],
    [2, 1, 12],
  ]) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, length, gl.SHORT, false, 14, offset);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  const u = (name) => gl.getUniformLocation(program, name);
  const view = u('view'),
    key = u('light'),
    sign = u('signY'),
    reveal = u('reveal');
  gl.uniform1i(u('amber'), id === 0 ? 1 : 0);
  const d = 1.255 / 6;
  const projection = new Matrix4().makePerspective(-d, d, d, -d, 1, 14);
  gl.uniformMatrix4fv(u('projection'), false, projection.elements);
  const transform = new Matrix4(),
    rx = new Matrix4(),
    ry = new Matrix4(),
    rotate = new Matrix4();
  return (x, y, amount) => {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(reveal, amount);
    gl.uniform3f(key, -0.65 + x * 0.85, 0.91 - y * 0.55, 1.28);
    const yaw = (id === 0 ? 0.32 : -0.245) + x * 0.29;
    const pitch = (id === 0 ? 0.135 : 0.2) - y * 0.24;
    for (let i = 0; i < (id === 0 ? 1 : 2); i++) {
      const side = i === 0 ? 1 : -1;
      const dy = id === 1 ? side * amount * 0.07 : 0;
      const dx = id === 0 ? 0.048 + amount * 0.065 : 0;
      transform.makeTranslation(dx, dy, -5.95 + amount * 0.34);
      transform
        .multiply(rx.makeRotationX(pitch))
        .multiply(ry.makeRotationY(yaw))
        .multiply(rotate.makeRotationZ(i * Math.PI));
      gl.uniformMatrix4fv(view, false, transform.elements);
      gl.uniform1f(sign, side);
      gl.drawElements(gl.TRIANGLES, indices.length / 2, gl.UNSIGNED_SHORT, 0);
    }
  };
}
const motion = matchMedia(
  '(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer:fine)',
);
function attach(anchor, id) {
  const canvas = anchor.querySelector('canvas');
  let draw,
    failed = false,
    frame = 0,
    last = 0;
  let x = 0,
    y = 0,
    z = 0;
  const goal = { x: 0, y: 0, z: 0 };
  function render(now) {
    frame = 0;
    const k = 1 - Math.exp(-Math.min(50, now - last) / 86);
    last = now;
    x += (goal.x - x) * k;
    y += (goal.y - y) * k;
    z += Math.sign(goal.z - z) * Math.min(Math.abs(goal.z - z), Math.min(50, now - last) / 410);
    const pending = Math.abs(x - goal.x) + Math.abs(y - goal.y) + Math.abs(z - goal.z) > 0.004;
    if (!pending) {
      x = goal.x;
      y = goal.y;
      z = goal.z;
    }
    draw(x, y, z * z * (3 - 2 * z));
    anchor.style.setProperty('--beam-x', (x * 9).toFixed(2) + 'px');
    anchor.style.setProperty('--beam-y', (y * 5).toFixed(2) + 'px');
    canvas.dataset.painted = '';
    canvas.dataset.pose = z ? 'interactive' : 'rest';
    if (pending) frame = requestAnimationFrame(render);
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    x = y = z = goal.x = goal.y = goal.z = 0;
    delete canvas.dataset.painted;
    anchor.style.removeProperty('--beam-x');
    anchor.style.removeProperty('--beam-y');
    canvas.dataset.pose = 'rest';
  }
  function update(px, py, t) {
    if (failed || document.hidden || !motion.matches) return;
    goal.x = px;
    goal.y = py;
    goal.z = t;
    if (!draw) {
      if (!t) return;
      try {
        draw = init(canvas, id);
      } catch {
        failed = true;
      }
      if (!draw) {
        failed = true;
        return;
      }
    }
    if (!frame) {
      last = performance.now() - 16;
      frame = requestAnimationFrame(render);
    }
  }
  function point(evt) {
    if (evt.pointerType === 'touch' || !motion.matches) return;
    const r = anchor.getBoundingClientRect();
    update(
      (2 * (evt.clientX - r.left)) / r.width - 1,
      (2 * (evt.clientY - r.top)) / r.height - 1,
      1,
    );
  }
  anchor.addEventListener('pointerenter', point);
  anchor.addEventListener('pointermove', point);
  anchor.addEventListener('pointerleave', () => update(0, 0, 0));
  anchor.addEventListener('focus', () => {
    if (anchor.matches(':focus-visible')) update(0.35, -0.28, 1);
  });
  anchor.addEventListener('blur', () => update(0, 0, 0));
  canvas.addEventListener('webglcontextlost', () => {
    failed = true;
    stop();
  });
  motion.addEventListener('change', stop);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
}
// The card's integration, not its position in the user's list, selects the mesh.
document
  .querySelectorAll('nav .art canvas')
  .forEach((c) => attach(c.closest('a'), c.closest('.transmission') ? 1 : 0));
