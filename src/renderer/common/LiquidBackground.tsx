/**
 * Animated background. "shader" mode is a small WebGL fragment shader (domain-warped noise
 * mixing the theme's three gradient colours), drawn at half resolution and ~30 fps. It stops
 * completely while the page is hidden or `paused` is set, and falls back to a CSS gradient
 * when WebGL is unavailable.
 */
import { useEffect, useRef, useState } from 'react';

const VERTEX = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAGMENT = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uBase;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= 0.5; }
  return v;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = uv * vec2(uRes.x / uRes.y, 1.0) * 1.6;
  float t = uTime * 0.045;
  vec2 q = vec2(fbm(p + t), fbm(p - t + 3.1));
  vec2 r = vec2(fbm(p + 2.0 * q + vec2(1.7, 9.2) + t * 1.3), fbm(p + 2.0 * q + vec2(8.3, 2.8) - t));
  float f = fbm(p + 2.5 * r);
  vec3 col = mix(uC1, uC2, smoothstep(0.15, 0.85, f));
  col = mix(col, uC3, smoothstep(0.35, 0.95, length(r)));
  col = mix(uBase, col, 0.82);
  float vignette = smoothstep(1.25, 0.2, length(uv - 0.5));
  col *= mix(0.78, 1.0, vignette);
  gl_FragColor = vec4(col, 1.0);
}`;

function hexToRgb(color: string): [number, number, number] {
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (m?.[1]) {
    const [r = 0, g = 0, b = 0] = m[1].split(',').map((x) => parseFloat(x) / 255);
    return [r, g, b];
  }
  let hex = color.replace('#', '');
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  const n = parseInt(hex.slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export interface BackgroundProps {
  type: 'shader' | 'gradient' | 'solid' | 'image' | 'video';
  value: string;
  dim: number;
  colors: { base: string; g1: string; g2: string; g3: string };
  paused: boolean;
  /** Image/video files are served by the browser from aether://media/<id>. */
  mediaUrl?: (id: string) => string;
}

function ShaderCanvas({ colors, paused, onFail }: { colors: BackgroundProps['colors']; paused: boolean; onFail: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const colorsRef = useRef(colors);
  const pausedRef = useRef(paused);
  colorsRef.current = colors;
  pausedRef.current = paused;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: false });
    if (!gl) {
      onFail();
      return;
    }
    const compile = (type: number, src: string) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vs || !fs || !program) {
      onFail();
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      onFail();
      return;
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(program, 'uRes');
    const uTime = gl.getUniformLocation(program, 'uTime');
    const uniforms = ['uBase', 'uC1', 'uC2', 'uC3'].map((n) => gl.getUniformLocation(program, n));

    let frame = 0;
    let last = 0;
    let elapsed = Math.random() * 1000;
    let previous = performance.now();
    const scale = 0.5;

    const resize = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth * scale));
      const h = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    };
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const dt = now - previous;
      previous = now;
      if (pausedRef.current || document.hidden) return;
      elapsed += dt / 1000;
      if (now - last < 33) return;
      last = now;
      resize();
      const c = colorsRef.current;
      [c.base, c.g1, c.g2, c.g3].forEach((color, i) => gl.uniform3fv(uniforms[i] ?? null, hexToRgb(color)));
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    frame = requestAnimationFrame(draw);
    const onLost = (e: Event) => {
      e.preventDefault();
      onFail();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('webglcontextlost', onLost);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [onFail]);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-hidden />;
}

export function LiquidBackground({ type, value, dim, colors, paused, mediaUrl }: BackgroundProps) {
  const [webglFailed, setWebglFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused) video.pause();
    else void video.play().catch(() => undefined);
  }, [paused, type, value]);

  const gradient = `radial-gradient(1200px 800px at 10% 10%, ${colors.g1}, transparent 60%), radial-gradient(1000px 700px at 90% 20%, ${colors.g2}, transparent 60%), radial-gradient(1200px 900px at 50% 100%, ${colors.g3}, transparent 60%), ${colors.base}`;
  let content: React.ReactNode;
  if (type === 'shader' && !webglFailed) {
    content = <ShaderCanvas colors={colors} paused={paused} onFail={() => setWebglFailed(true)} />;
  } else if (type === 'solid') {
    content = <div className="absolute inset-0" style={{ background: /^#|^rgb/.test(value) ? value : colors.base }} />;
  } else if (type === 'image' && value && mediaUrl) {
    content = <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url("${mediaUrl(value)}")`, backgroundColor: colors.base }} />;
  } else if (type === 'video' && value && mediaUrl) {
    content = <video ref={videoRef} className="absolute inset-0 w-full h-full object-cover" src={mediaUrl(value)} autoPlay muted loop playsInline />;
  } else {
    content = <div className="absolute inset-0" style={{ background: gradient }} />;
  }
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden" aria-hidden style={{ background: colors.base }}>
      {content}
      <div className="absolute inset-0" style={{ background: `rgba(0,0,0,${dim})` }} />
    </div>
  );
}
