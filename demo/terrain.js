const terrainHalfWidth = 3.15;
const terrainHalfDepth = 2.05;
const terrainTarget = [0, 0.42, 0];
const terrainLens = 0.41;
const orbitDefaults = { angle: -0.50, tilt: 0.72, zoom: 1 };

const limit = (value, min, max) => Math.max(min, Math.min(max, value));
const dotProduct = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function unitVector(vector) {
  const length = Math.hypot(...vector);
  return vector.map((coordinate) => coordinate / length);
}

function crossProduct(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function latticeNoise(x, z) {
  let hash = Math.imul(x + 713, 374761393) + Math.imul(z + 971, 668265263);
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967295;
}

function groundNoise(x, z) {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const dx = x - i;
  const dz = z - j;
  const a = dx * dx * (3 - 2 * dx);
  const b = dz * dz * (3 - 2 * dz);
  const low = latticeNoise(i, j) * (1 - a) + latticeNoise(i + 1, j) * a;
  const high = latticeNoise(i, j + 1) * (1 - a) + latticeNoise(i + 1, j + 1) * a;
  return low * (1 - b) + high * b;
}

function terrainElevation(x, z, areas = 3) {
  const u = (x / terrainHalfWidth + 1) / 2;
  const v = (z / terrainHalfDepth + 1) / 2;
  const folded = groundNoise(x * 1.22 + z * 0.48, z * 1.13);
  const stone = groundNoise(x * 3.35 - z * 0.7, z * 3.1);
  const gravel = groundNoise(x * 9.1, z * 10.3);
  let range = 0;
  for (let index = 0; index < areas; index += 1) {
    const center = (index + 0.5) / areas;
    const summit = index === 1 ? 0.19 : 0.24;
    const bend = (0.027 * Math.sin(v * 10 + index * 3.2) + (folded - 0.5) * 0.020) / Math.sqrt(areas);
    const dx = (u - center - bend) * areas;
    const dz = (v - summit) / (v < summit ? 0.25 : 0.43);
    const crest = Math.exp(-Math.abs(dx) * 4.8 - dz * dz * 1.42);
    const foothills = Math.exp(-(dx * dx * 6.4 + dz * dz * 1.36));
    const spurX = dx + (index % 2 ? 0.27 : -0.25) * (0.45 + v);
    const spurZ = (v - 0.44) / 0.25;
    const spur = Math.exp(-Math.abs(spurX) * 7.5 - spurZ * spurZ);
    range += crest * (index === 1 ? 1.36 : 1.23) + foothills * 0.44 + spur * 0.41;
  }
  const erosion = Math.abs(0.5 - groundNoise(x * 4.6 + z * 1.5, z * 1.8));
  const detail = (folded - 0.5) * 0.42 + (stone - 0.5) * 0.23 + (gravel - 0.5) * 0.10 - erosion * 0.16;
  const edge = limit(Math.min(u, 1 - u, v, 1 - v) * 14, 0, 1);
  const relief = edge * edge * (3 - 2 * edge);
  return 0.10 + relief * Math.max(0.016, range * (0.92 + detail) + (folded - 0.43) * 0.10);
}

function terrainLocation(u, v, lift = 0, areas = 3) {
  const x = (2 * u - 1) * terrainHalfWidth;
  const z = (2 * v - 1) * terrainHalfDepth;
  return [x, terrainElevation(x, z, areas) + lift, z];
}

function buildTerrainGeometry(areas = 3) {
  const vertices = [];
  const indices = [];
  const divisionsX = 134;
  const divisionsZ = 94;

  function vertex(position, normal, material) {
    const index = vertices.length / 7;
    vertices.push(...position, ...normal, material);
    return index;
  }

  for (let j = 0; j <= divisionsZ; j += 1) {
    for (let i = 0; i <= divisionsX; i += 1) {
      const position = terrainLocation(i / divisionsX, j / divisionsZ, 0, areas);
      const [x, , z] = position;
      const step = 0.018;
      const dx = terrainElevation(x - step, z, areas) - terrainElevation(x + step, z, areas);
      const dz = terrainElevation(x, z - step, areas) - terrainElevation(x, z + step, areas);
      const normal = unitVector([dx, 2 * step, dz]);
      const index = vertex(position, normal, 0);
      if (i < divisionsX && j < divisionsZ) {
        const below = index + divisionsX + 1;
        indices.push(index, below, index + 1, index + 1, below, below + 1);
      }
    }
  }

  function wall(from, to, normal) {
    const bottom = -0.34;
    const top = 0.10;
    const a = vertex([from[0], top, from[1]], normal, 1);
    const b = vertex([to[0], top, to[1]], normal, 1);
    const c = vertex([to[0], bottom, to[1]], normal, 1);
    const d = vertex([from[0], bottom, from[1]], normal, 1);
    indices.push(a, b, c, a, c, d);
  }

  const w = terrainHalfWidth;
  const d = terrainHalfDepth;
  wall([-w, d], [w, d], [0, 0, 1]);
  wall([w, -d], [-w, -d], [0, 0, -1]);
  wall([w, d], [w, -d], [1, 0, 0]);
  wall([-w, -d], [-w, d], [-1, 0, 0]);

  const groundStart = indices.length;
  const ground = [
    [-5.2, -0.37, -4.5], [5.2, -0.37, -4.5],
    [5.2, -0.37, 4.5], [-5.2, -0.37, 4.5],
  ].map((position) => vertex(position, [0, 1, 0], 2));
  indices.push(ground[0], ground[1], ground[2], ground[0], ground[2], ground[3]);

  return {
    vertices: new Float32Array(vertices),
    indices: new Uint16Array(indices),
    groundStart,
  };
}

const terrainVertexShader = `
  attribute vec3 aPosition;
  attribute vec3 aNormal;
  attribute float aMaterial;
  uniform vec3 uEye;
  uniform vec3 uForward;
  uniform vec3 uRight;
  uniform vec3 uUp;
  uniform vec2 uLens;
  varying vec3 vPosition;
  varying vec3 vNormal;
  varying float vMaterial;

  void main() {
    vec3 offset = aPosition - uEye;
    float depth = dot(offset, uForward);
    gl_Position = vec4(
      dot(offset, uRight) * uLens.x,
      dot(offset, uUp) * uLens.y,
      (36.1 * depth - 7.2) / 35.9,
      depth
    );
    vPosition = aPosition;
    vNormal = aNormal;
    vMaterial = aMaterial;
  }
`;

const terrainFragmentShader = `
  precision mediump float;
  uniform float uArea;
  uniform float uAreaCount;
  varying vec3 vPosition;
  varying vec3 vNormal;
  varying float vMaterial;

  void main() {
    vec3 light = normalize(vec3(-0.68, 0.75, 0.38));
    vec3 normal = normalize(vNormal);
    float shade = 0.40 + 0.69 * max(dot(normal, light), 0.0);
    float x = vPosition.x;
    float y = vPosition.y;
    float z = vPosition.z;

    if (vMaterial > 1.5) {
      vec2 feather = vec2(smoothstep(3.0, 5.0, abs(x)), smoothstep(1.9, 3.8, abs(z)));
      float shadow = (1.0 - feather.x) * (1.0 - feather.y);
      gl_FragColor = vec4(0.025, 0.033, 0.044, shadow * 0.72);
      return;
    }

    float zone = clamp(floor((x / 6.30 + 0.5) * uAreaCount), 0.0, uAreaCount - 1.0);
    float fine = sin(x * 79.0 + z * 66.0) * sin(z * 77.0 - x * 52.0);
    float mottled = sin(x * 9.3 + z * 7.1) * sin(z * 11.7 - x * 4.8);
    vec3 color;

    if (vMaterial > 0.5) {
      float layer = smoothstep(0.28, 0.72, fract((y + 0.40 + mottled * 0.015) * 24.0));
      float rim = smoothstep(-0.08, 0.095, y);
      color = mix(vec3(0.15, 0.16, 0.18), vec3(0.30, 0.31, 0.34), rim * 0.75 + layer * 0.10);
      color += vec3(fine * 0.006);
    } else {
      float elevation = clamp(y / 1.78, 0.0, 1.0);
      float slope = 1.0 - normal.y;
      vec3 grass = mix(vec3(0.23, 0.29, 0.28), vec3(0.37, 0.41, 0.39), smoothstep(0.15, 0.48, elevation));
      grass += zone < 0.5 ? vec3(0.025, 0.012, -0.016) : (zone < 1.5 ? vec3(-0.014, 0.014, 0.005) : vec3(-0.006, 0.010, 0.038));
      vec3 stone = mix(vec3(0.34, 0.35, 0.37), vec3(0.59, 0.62, 0.65), elevation);
      float rocky = smoothstep(0.21, 0.67, slope + elevation * 0.38 + mottled * 0.10);
      color = mix(grass, stone, rocky);
      float snow = smoothstep(0.69, 0.97, elevation + 0.08 * mottled) * smoothstep(0.32, 0.82, normal.y);
      color = mix(color, vec3(0.76, 0.80, 0.84), snow * 0.78);
      float streamX = -0.79 + sin(z * 1.08) * 0.37 + sin(z * 2.72) * 0.09;
      float river = (1.0 - smoothstep(0.033, 0.105, abs(x - streamX)))
        * (1.0 - smoothstep(0.17, 0.43, y)) * (1.0 - smoothstep(1.81, 2.03, abs(z)));
      color = mix(color, vec3(0.17, 0.31, 0.36), river * 0.76);
      color += vec3(fine * 0.012 + mottled * 0.017);
      float stripe = abs(fract(y * 9.0 + 0.5) - 0.5);
      float contour = (1.0 - smoothstep(0.012, 0.088, stripe)) * smoothstep(0.19, 0.45, y);
      color = mix(color, color * 0.52, contour * 0.12);
      shade *= 0.84 + 0.16 * smoothstep(0.16, 0.58, y);
    }

    if (uArea >= 0.0) {
      if (abs(zone - uArea) > 0.5) color = mix(color, vec3(0.16, 0.20, 0.24), 0.66);
    }
    gl_FragColor = vec4(color * shade, 1.0);
  }
`;

function createTerrainProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, terrainVertexShader], [gl.FRAGMENT_SHADER, terrainFragmentShader]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  return program;
}

function createTerrainSandbox(stage, canvas, requestDraw) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false });
  if (!gl) return null;

  let program;
  try {
    program = createTerrainProgram(gl);
  } catch (error) {
    console.warn("Could not initialize the 3D terrain.", error);
    return null;
  }

  let areaCount = 3;
  let geometry = buildTerrainGeometry(areaCount);
  gl.useProgram(program);

  const vertexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, geometry.vertices, gl.STATIC_DRAW);
  for (const [name, size, offset] of [["aPosition", 3, 0], ["aNormal", 3, 12], ["aMaterial", 1, 24]]) {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 28, offset);
  }

  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW);
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const uniforms = Object.fromEntries(
    ["Eye", "Forward", "Right", "Up", "Lens", "Area", "AreaCount"].map((name) => [name, gl.getUniformLocation(program, "u" + name)]),
  );
  const view = { ...orbitDefaults };
  const autoButton = stage.querySelector("[data-orbit='auto']");
  let automatic = false;
  let frame = 0;
  let lastTime = 0;
  let drag = null;
  let visibleCamera = null;

  function cameraFor(width, height) {
    const aspect = width / height;
    const distance = Math.max(8.3, 9.35 / aspect) * view.zoom;
    const horizontal = Math.cos(view.tilt) * distance;
    const offset = [Math.sin(view.angle) * horizontal, Math.sin(view.tilt) * distance, Math.cos(view.angle) * horizontal];
    const eye = terrainTarget.map((coordinate, index) => coordinate + offset[index]);
    const forward = unitVector(offset.map((coordinate) => -coordinate));
    const right = unitVector(crossProduct(forward, [0, 1, 0]));
    const up = crossProduct(right, forward);
    return { eye, forward, right, up, aspect, width, height };
  }

  function draw(width, height, area) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    visibleCamera = cameraFor(width, height);
    const camera = visibleCamera;
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const name of ["Eye", "Forward", "Right", "Up"]) gl.uniform3fv(uniforms[name], camera[name.toLowerCase()]);
    gl.uniform2f(uniforms.Lens, 1 / (terrainLens * camera.aspect), 1 / terrainLens);
    gl.uniform1f(uniforms.Area, area);
    gl.uniform1f(uniforms.AreaCount, areaCount);
    gl.depthMask(false);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, geometry.groundStart * 2);
    gl.depthMask(true);
    gl.drawElements(gl.TRIANGLES, geometry.groundStart, gl.UNSIGNED_SHORT, 0);
    if (automatic) schedule();
  }

  function project(position) {
    const camera = visibleCamera;
    const offset = position.map((coordinate, index) => coordinate - camera.eye[index]);
    const depth = dotProduct(offset, camera.forward);
    const x = dotProduct(offset, camera.right) / (terrainLens * depth * camera.aspect);
    const y = dotProduct(offset, camera.up) / (terrainLens * depth);
    return { x: camera.width * (1 + x) / 2, y: camera.height * (1 - y) / 2, depth };
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame((time) => {
      frame = 0;
      if (automatic && lastTime) view.angle += Math.min(time - lastTime, 40) * 0.00036;
      lastTime = automatic ? time : 0;
      requestDraw();
    });
  }

  function setAutomatic(enabled) {
    automatic = enabled;
    lastTime = 0;
    autoButton.setAttribute("aria-pressed", String(enabled));
    autoButton.textContent = enabled ? "停止环视" : "自动环视";
    schedule();
  }

  function rotate(angle, tilt) {
    view.angle += angle;
    view.tilt = limit(view.tilt + tilt, 0.23, 1.38);
    schedule();
  }

  function zoomBy(factor) {
    view.zoom = limit(view.zoom * factor, 0.67, 1.8);
    schedule();
  }

  function reset() {
    Object.assign(view, orbitDefaults);
    setAutomatic(false);
  }

  stage.addEventListener("pointerdown", (event) => {
    if (canvas.hidden || event.button !== 0 || drag || event.target.closest("button")) return;
    setAutomatic(false);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("is-dragging");
  });
  stage.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    rotate((drag.x - event.clientX) * 0.007, (event.clientY - drag.y) * 0.006);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  const endDrag = (event) => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    stage.classList.remove("is-dragging");
  };
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) stage.addEventListener(event, endDrag);
  stage.addEventListener("wheel", (event) => {
    if (canvas.hidden || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    zoomBy(event.deltaY > 0 ? 1.10 : 1 / 1.10);
  }, { passive: false });

  const controls = {
    auto: () => setAutomatic(!automatic),
    reset,
    closer: () => zoomBy(1 / 1.13),
    farther: () => zoomBy(1.13),
  };
  for (const button of stage.querySelectorAll("[data-orbit]")) {
    button.addEventListener("click", controls[button.dataset.orbit]);
  }
  stage.addEventListener("keydown", (event) => {
    if (event.target !== stage || canvas.hidden) return;
    const keys = {
      ArrowLeft: () => rotate(0.12, 0),
      ArrowRight: () => rotate(-0.12, 0),
      ArrowUp: () => rotate(0, 0.08),
      ArrowDown: () => rotate(0, -0.08),
      "+": controls.closer,
      "-": controls.farther,
      Home: reset,
    };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    setAutomatic(false);
    keys[event.key]();
  });

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    setAutomatic(false);
    stage.dispatchEvent(new Event("terrainunavailable"));
  });

  function setAreas(count) {
    if (count === areaCount) return;
    areaCount = count;
    geometry = buildTerrainGeometry(areaCount);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW);
  }

  return { draw, project, setAreas, location: (u, v, lift) => terrainLocation(u, v, lift, areaCount) };
}
