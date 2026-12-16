/**
 * Aether's animated "liquid metal" mark. A tiny WebGL shader renders a chrome-like flowing
 * surface clipped to the logo shape (an SVG mask). Inspired by the liquid-logo project
 * (MIT); written from scratch so no extra dependency is needed. Static SVG fallback without
 * WebGL or with reduced motion.
 */
import { useEffect, useRef, useState } from 'react';

const LOGO_PATH = 'M50 6 L92 90 H72 L64 72 H36 L28 90 H8 Z M43 56 H57 L50 40 Z';

const FRAG = `
precision mediump float;
uniform vec2 uRes; uniform float uTime; uniform vec3 uTint;
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float t = uTime * 0.6;
  float w = sin(uv.x * 7.0 + t) * 0.5 + sin(uv.y * 9.0 - t * 1.3) * 0.5 + sin((uv.x + uv.y) * 5.0 + t * 0.7);
  float bands = 0.5 + 0.5 * sin(w * 3.1416 + uv.y * 6.0);
  vec3 steel = mix(vec3(0.16, 0.18, 0.24), vec3(0.96, 0.97, 1.0), smoothstep(0.1, 0.9, bands));
  vec3 col = mix(steel, uTint, 0.28 + 0.2 * sin(t + uv.x * 3.0));
  float spec = pow(max(0.0, sin(w * 2.0 + 1.2)), 18.0);
  gl_FragColor = vec4(col + spec * 0.6, 1.0);
}`;

export function LiquidLogo({ size = 64, tint = '#7c9cff', animate = true }: { size?: number; tint?: string; animate?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [fallback, setFallback] = useState(!animate);

  useEffect(() => {
    if (!animate) return;
    const canvas = ref.current;
    const gl = canvas?.getContext('webgl', { premultipliedAlpha: false });
    if (!canvas || !gl) {
      setFallback(true);
      return;
    }
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setFallback(true);
      return;
    }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const n = parseInt(tint.replace('#', '').slice(0, 6), 16) || 0x7c9cff;
    gl.uniform3f(gl.getUniformLocation(prog, 'uTint'), ((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), canvas.width, canvas.height);
    const uTime = gl.getUniformLocation(prog, 'uTime');
    let raf = 0;
    const start = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      gl.uniform1f(uTime, (now - start) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [animate, size, tint]);

  const mask = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path fill-rule='evenodd' d='${LOGO_PATH}'/></svg>`)}")`;
  if (fallback) {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" aria-label="Aether">
        <defs>
          <linearGradient id="ae-logo-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.5" stopColor={tint} />
            <stop offset="1" stopColor="#3b4262" />
          </linearGradient>
        </defs>
        <path d={LOGO_PATH} fill="url(#ae-logo-g)" fillRule="evenodd" />
      </svg>
    );
  }
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label="Aether"
      style={{ width: size, height: size, maskImage: mask, WebkitMaskImage: mask, maskSize: '100% 100%', WebkitMaskSize: '100% 100%' }}
    />
  );
}

/** SVG filter used by `.glass.liquid` to refract the background (displacement map). */
export function LiquidFilterDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      <filter id="ae-liquid-filter" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.008 0.012" numOctaves="2" seed="7" result="noise" />
        <feGaussianBlur in="noise" stdDeviation="2" result="soft" />
        <feDisplacementMap in="SourceGraphic" in2="soft" scale="38" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  );
}
