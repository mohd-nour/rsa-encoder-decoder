/*
 * The figure: a circle of numbers with chords across it.
 *
 * Every key has its own. A few hundred points sit evenly around the circle, and a chord joins
 * each one to another point, found by multiplying its place by the key's own numbers. All of
 * those numbers come from the key's fingerprint, so another key draws another figure.
 *
 * On top of it goes the walk: the numbers RSA passes through while it works, each one a place
 * on the same circle. WebGL draws all chords as thin rectangles with soft edges.
 */
const TAU = Math.PI * 2;
const LINES = 1000;

// The numbers that make a figure, from a 32-byte fingerprint.
function shapeOf(fingerprint) {
  const pick = (i, list) => list[fingerprint[i] % list.length];
  const part = (i, low, high) => low + ((high - low) * (fingerprint[i] * 256 + fingerprint[i + 1])) / 65536;
  return {
    times: pick(0, [2, 3, 4, 5, 6, -2, -3, -4, -5]),
    waves: pick(2, [2, 3, 4, 5, 6, 7]), // the far ends come inwards in waves
    depth: part(3, 0.4, 1.1),
    folds: pick(5, [1, 2, 3, 4, 5]), // and swing back and forth, which folds the figure
    swing: part(6, 0.02, 0.16),
    phase: part(8, 0, 1),
    turn: part(10, 0, 1),
  };
}

const CHORD = `
  attribute vec3 spot; // which chord, which end, which side
  uniform vec2 size, middle;
  uniform float radius, thick, times, waves, depth, folds, swing, phase, turn, shown;
  varying float across, strength;
  const float TAU = 6.2831853;
  vec2 at(float turns, float reach) {
    return middle + radius * reach * vec2(sin(turns * TAU), -cos(turns * TAU));
  }
  void main() {
    float from = spot.x / ${LINES}.;
    float to = from * times + phase + swing * sin(from * folds * TAU);
    vec2 a = at(from + turn, 1.);
    vec2 b = at(to + turn, 1. - depth * (.5 + .5 * cos(from * waves * TAU)));
    vec2 along = normalize(b - a + vec2(1e-4, 0.));
    b = mix(a, b, shown);
    float half_ = thick * .5 + 1.;
    vec2 p = mix(a, b, spot.y) + vec2(-along.y, along.x) * spot.z * half_;
    across = spot.z * half_;
    strength = 1.;
    gl_Position = vec4(p.x / size.x * 2. - 1., 1. - p.y / size.y * 2., 0, 1);
  }`;

const JUMP = `
  attribute vec4 spot; // where from, where to (in turns), which end, which side
  attribute float step;
  uniform vec2 size, middle;
  uniform float radius, thick, head, trail, rest;
  varying float across, strength;
  const float TAU = 6.2831853;
  vec2 at(float turns) { return middle + radius * vec2(sin(turns * TAU), -cos(turns * TAU)); }
  void main() {
    float age = head - step;
    vec2 a = at(spot.x);
    vec2 b = at(spot.y);
    vec2 along = normalize(b - a + vec2(1e-4, 0.));
    b = mix(a, b, clamp(age, 0., 1.));
    float half_ = thick * .5 + 1.;
    vec2 p = mix(a, b, spot.z) + vec2(-along.y, along.x) * spot.w * half_;
    across = spot.w * half_;
    strength = age <= 0. ? 0. : mix(rest, 1., clamp(1. - age / trail, 0., 1.));
    gl_Position = vec4(p.x / size.x * 2. - 1., 1. - p.y / size.y * 2., 0, 1);
  }`;

const PAINT = `
  precision mediump float;
  uniform vec4 colour;
  uniform float width;
  varying float across, strength;
  void main() {
    float cover = clamp(width * .5 + .5 - abs(across), 0., 1.) * colour.a * strength;
    gl_FragColor = vec4(colour.rgb * cover, cover);
  }`;

const RED = [0.906, 0.204, 0.29];
const INK = [0.11, 0.11, 0.11];

class Figure {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: false });
    this.walk = null;
    if (!this.gl) return;
    this.setUp();
    canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      this.setUp();
      if (this.walk) this.setWalk(this.walk);
    });
  }

  setUp() {
    const { gl } = this;
    const build = (vertex) => {
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, PAINT]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      const names = {};
      for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
        const { name } = gl.getActiveUniform(program, i);
        names[name] = gl.getUniformLocation(program, name);
      }
      return { program, names, at: (name) => gl.getAttribLocation(program, name) };
    };
    this.chords = build(CHORD);
    this.jumps = build(JUMP);
    const corners = [];
    for (let i = 0; i < LINES; i++) {
      for (const [end, side] of [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]]) corners.push(i, end, side);
    }
    this.chordData = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.chordData);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
    this.jumpData = gl.createBuffer();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  // The places a walk passes through, each from 0 to 1 around the circle.
  setWalk(places) {
    this.walk = places;
    if (!this.gl || !places) return;
    const { gl } = this;
    const data = [];
    for (let i = 0; i + 1 < places.length; i++) {
      for (const [end, side] of [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]]) {
        data.push(places[i], places[i + 1], end, side, i);
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.jumpData);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
  }

  // Everything is in canvas pixels. `head` is how many jumps of the walk have been made.
  draw({ x, y, radius, scale, shape, shown = 1, strength = 0.42, head = 0, trail = 1e9, rest = 1, thick = 2.2, ink = 1 }) {
    const { gl, canvas } = this;
    if (!gl) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const use = ({ program, names }, values) => {
      gl.useProgram(program);
      gl.uniform2f(names.size, canvas.width, canvas.height);
      gl.uniform2f(names.middle, x, y);
      for (const [name, value] of Object.entries(values)) gl.uniform1f(names[name], value);
      gl.uniform1f(names.width, values.thick);
    };
    use(this.chords, { radius, thick: 0.8 * scale, shown, ...shape });
    gl.uniform4f(this.chords.names.colour, ...RED, strength);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.chordData);
    let at = this.chords.at('spot');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, LINES * 6);

    if (!this.walk || head <= 0 || !ink) return;
    use(this.jumps, { radius, thick: thick * scale, head, trail, rest });
    gl.uniform4f(this.jumps.names.colour, ...INK, ink);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.jumpData);
    at = this.jumps.at('spot');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 20, 0);
    const step = this.jumps.at('step');
    gl.enableVertexAttribArray(step);
    gl.vertexAttribPointer(step, 1, gl.FLOAT, false, 20, 16);
    gl.drawArrays(gl.TRIANGLES, 0, Math.min(this.walk.length - 1, Math.ceil(head)) * 6);
    if (step !== 0) gl.disableVertexAttribArray(step);
  }
}
