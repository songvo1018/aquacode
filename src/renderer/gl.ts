export type Program = { handle: WebGLProgram; u: Record<string, WebGLUniformLocation> };

export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const handle = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost())
      throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    gl.attachShader(handle, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost())
    throw new Error(gl.getProgramInfoLog(handle) ?? "link");
  const u: Program["u"] = {};
  const n = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) ?? 0;
  for (let i = 0; i < n; i++) {
    const { name } = gl.getActiveUniform(handle, i)!;
    u[name] = gl.getUniformLocation(handle, name)!;
  }
  return { handle, u };
}

export function createTexture(
  gl: WebGL2RenderingContext, internal: number, format: number, type: number,
  w: number, h: number, data: ArrayBufferView | null = null,
): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data as ArrayBufferView<ArrayBuffer> | null);
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
  for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  return t;
}

export interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; extra?: WebGLTexture }

export function createTarget(gl: WebGL2RenderingContext, w: number, h: number, integer = false): Target {
  const tex = integer
    ? createTexture(gl, gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, w, h)
    : createTexture(gl, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, w, h);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fbo };
}

/** Два цветовых буфера, которые пишет один шейдер */
export function createDoubleTarget(gl: WebGL2RenderingContext, w: number, h: number): Target {
  const target = createTarget(gl, w, h);
  const extra = createTexture(gl, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, w, h);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, extra, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  return { ...target, extra };
}

export function deleteTarget(gl: WebGL2RenderingContext, t: Target): void {
  gl.deleteTexture(t.tex);
  if (t.extra) gl.deleteTexture(t.extra);
  gl.deleteFramebuffer(t.fbo);
}
