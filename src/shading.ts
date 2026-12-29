import * as THREE from "three";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";

/** How far a surface can shade its neighbours, in metres. */
const RADIUS = 2.2;
/** Metres from the camera by which the shading has faded out. */
const REACH = 170;
const SAMPLES = 12;

const VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/** Works out how far away each part of the picture is. The range holds the camera's nearest and furthest distances. */
const distanceCode = (read: string) => `
  uniform sampler2D tDepth;
  uniform vec2 range;
  float distanceAt(vec2 uv) {
    return range.x * range.y / (range.y - ${read}.x * (range.y - range.x));
  }`;

/** Finds how much of the open air around each point is blocked, by looking at what is near it in the picture. */
const FIND = `
  ${distanceCode("textureLod(tDepth, uv, 0.0)")}
  uniform vec4 lens;
  uniform vec2 size;
  varying vec2 vUv;
  vec3 placeAt(vec2 uv) {
    float z = distanceAt(uv);
    return vec3((uv * 2.0 - 1.0 + lens.zw) * lens.xy * z, -z);
  }
  void main() {
    vec2 texel = 1.0 / size;
    vec2 uv = (floor(vUv * size) + 0.5) * texel;
    vec3 p = placeAt(uv);
    float z = -p.z;
    if (z > ${REACH}.0) {
      gl_FragColor = vec4(1.0, z, 0.0, 1.0);
      return;
    }
    // At the edge of an object, only the neighbour on the same surface says which way it faces
    vec3 left = p - placeAt(uv - vec2(texel.x, 0.0)), right = placeAt(uv + vec2(texel.x, 0.0)) - p;
    vec3 below = p - placeAt(uv - vec2(0.0, texel.y)), above = placeAt(uv + vec2(0.0, texel.y)) - p;
    vec3 normal = normalize(cross(abs(left.z) < abs(right.z) ? left : right, abs(below.z) < abs(above.z) ? below : above));

    float reach = min(${RADIUS} / (2.0 * lens.y * z), 0.16);
    // Close up the search covers less ground, and what it finds counts over that shorter distance
    float radius = reach * 2.0 * lens.y * z;
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    float blocked = 0.0;
    for (int i = 0; i < ${SAMPLES}; i++) {
      float share = (float(i) + 0.5) / ${SAMPLES}.0;
      float angle = turn + float(i) * 2.3999632;
      vec3 there = placeAt(uv + vec2(cos(angle) * size.y / size.x, sin(angle)) * reach * share) - p;
      float gap = length(there) + 1e-4;
      float near = max(1.0 - gap / (radius * 1.15), 0.0);
      blocked += max(dot(there, normal) / gap - 0.1, 0.0) * near;
    }
    gl_FragColor = vec4(exp(-blocked * 6.0 / ${SAMPLES}.0), z, 0.0, 1.0);
  }`;

/** Smooths out the grain along one direction, without crossing from one object to another. */
const SMOOTH = `
  uniform sampler2D tShade;
  uniform vec2 along;
  varying vec2 vUv;
  void main() {
    vec2 middle = textureLod(tShade, vUv, 0.0).xy;
    float sum = middle.x, total = 1.0;
    for (int i = -3; i <= 3; i++) {
      if (i == 0) continue;
      vec2 other = textureLod(tShade, vUv + along * float(i), 0.0).xy;
      float weight = max(1.0 - abs(other.y - middle.y) / (0.12 + middle.y * 0.02), 0.0);
      sum += other.x * weight;
      total += weight;
    }
    gl_FragColor = vec4(sum / total, middle.y, 0.0, 1.0);
  }`;

/** Darkens places that light struggles to reach, such as under trains, platforms and eaves. Uses half the picture's resolution. */
export class SoftShading extends Pass {
  private camera: THREE.PerspectiveCamera;
  private targets = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  }));
  private find = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FIND, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { tDepth: { value: null }, range: { value: new THREE.Vector2() }, lens: { value: new THREE.Vector4() }, size: { value: new THREE.Vector2() } },
  });
  private smooth = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: SMOOTH, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { tShade: { value: null }, along: { value: new THREE.Vector2() } },
  });
  private quad = new FullScreenQuad();

  constructor(camera: THREE.PerspectiveCamera) {
    super();
    this.camera = camera;
    this.needsSwap = false;
  }

  /** How open each point is from 0 to 1, then its distance from the camera. */
  get result() {
    return this.targets[0];
  }

  setSize(width: number, height: number) {
    this.find.uniforms.size.value.set(width, height);
    for (const target of this.targets) target.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
  }

  render(renderer: THREE.WebGLRenderer, _: THREE.WebGLRenderTarget, picture: THREE.WebGLRenderTarget) {
    const { find, smooth, quad, camera, targets: [result, spare] } = this;
    const { elements: e } = camera.projectionMatrix;
    find.uniforms.tDepth.value = picture.depthTexture;
    find.uniforms.range.value.set(camera.near, camera.far);
    find.uniforms.lens.value.set(1 / e[0], 1 / e[5], e[8], e[9]);
    const draw = (material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget) => {
      quad.material = material;
      renderer.setRenderTarget(target);
      quad.render(renderer);
    };
    draw(find, result);
    for (const [from, to, x, y] of [[result, spare, 1, 0], [spare, result, 0, 1]] as const) {
      smooth.uniforms.tShade.value = from.texture;
      smooth.uniforms.along.value.set(x / from.width, y / from.height);
      draw(smooth, to);
    }
  }
}

/** Puts the finished picture on the screen, with the soft shading laid over it. */
export class FinishPass extends OutputPass {
  private camera: THREE.PerspectiveCamera;
  private shading: SoftShading;
  private fog: THREE.Fog;

  constructor(camera: THREE.PerspectiveCamera, shading: SoftShading, fog: THREE.Fog) {
    super();
    this.camera = camera;
    this.shading = shading;
    this.fog = fog;
    this.needsSwap = false;
    Object.assign(this.uniforms, {
      tDepth: { value: null }, tShade: { value: null }, range: { value: new THREE.Vector2() },
      shadeSize: { value: new THREE.Vector2() }, fogRange: { value: new THREE.Vector2() },
    });
    this.material.fragmentShader = this.material.fragmentShader
      .replace("void main() {", `
        ${distanceCode("texture2D(tDepth, uv)")}
        uniform sampler2D tShade;
        uniform vec2 shadeSize, fogRange;
        /** Blends the nearest half-size results, preferring those from the same surface. */
        float openAt(vec2 uv, float z) {
          vec2 grid = uv * shadeSize - 0.5;
          vec2 corner = floor(grid), part = grid - corner;
          float sum = 0.0, total = 0.0;
          for (int i = 0; i < 4; i++) {
            vec2 offset = vec2(i == 1 || i == 3 ? 1.0 : 0.0, i > 1 ? 1.0 : 0.0);
            vec2 found = texture2D(tShade, (corner + offset + 0.5) / shadeSize).xy;
            vec2 share = mix(1.0 - part, part, offset);
            float weight = (share.x * share.y + 0.02) / (0.02 + abs(found.y - z) / z);
            sum += found.x * weight;
            total += weight;
          }
          return sum / total;
        }
        void main() {`)
      .replace("gl_FragColor = texture2D( tDiffuse, vUv );", `gl_FragColor = texture2D( tDiffuse, vUv );
        float z = distanceAt(vUv);
        if (z < ${REACH}.0) {
          float open = mix(openAt(vUv, z), 1.0, max(smoothstep(${REACH}.0 * 0.4, ${REACH}.0, z), smoothstep(fogRange.x, fogRange.y, z)));
          // Lamps and sunlit surfaces are lit directly, so they lose less
          float bright = dot(gl_FragColor.rgb, vec3(0.25, 0.6, 0.15));
          gl_FragColor.rgb *= mix(open, 1.0, smoothstep(0.35, 1.4, bright) * 0.8);
        }`);
  }

  render(...args: Parameters<OutputPass["render"]>) {
    const { camera, fog, shading, uniforms } = this;
    uniforms.tDepth.value = args[2].depthTexture;
    uniforms.tShade.value = shading.result.texture;
    uniforms.range.value.set(camera.near, camera.far);
    uniforms.shadeSize.value.set(shading.result.width, shading.result.height);
    uniforms.fogRange.value.set(fog.near, fog.far);
    super.render(...args);
  }
}
