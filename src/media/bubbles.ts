// Image-space rectangles use fractions of the unrotated artwork, independent
// of device pixels, browser zoom, scroll position and orientation.
export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export function rotateBox(box: Box, turns: number): Box {
  let { x, y, w, h } = box
  for (let i = 0; i < ((turns % 4) + 4) % 4; i++) [x, y, w, h] = [1 - y - h, x, h, w]
  return { x, y, w, h }
}

export function styleFor(box: Box) {
  return {
    left: box.x * 100 + '%',
    top: box.y * 100 + '%',
    width: box.w * 100 + '%',
    height: box.h * 100 + '%',
  }
}

function canvas(width: number, height: number) {
  const output = document.createElement('canvas')
  output.width = Math.max(1, Math.round(width))
  output.height = Math.max(1, Math.round(height))
  const context = output.getContext('2d', { willReadFrequently: true })!
  context.fillStyle = 'white'
  context.fillRect(0, 0, width, height)
  return context
}
function ink(context: CanvasRenderingContext2D) {
  const { width, height } = context.canvas
  const pixels = context.getImageData(0, 0, width, height).data
  const dark = new Uint8Array(width * height)
  for (let i = 0; i < dark.length; i++)
    dark[i] = pixels[4 * i] + pixels[4 * i + 1] + pixels[4 * i + 2] < 3 * 192 ? 1 : 0
  return dark
}

// Find enclosed, mostly white regions with dark text in the middle. The
// candidates are suggestions only; recognition always requires a second action.
export function detect(bitmap: ImageBitmap) {
  const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height))
  const c = canvas(bitmap.width * scale, bitmap.height * scale)
  const { width, height } = c.canvas
  c.drawImage(bitmap, 0, 0, width, height)
  const pixels = ink(c)
  c.canvas.width = 0
  return enclosed(pixels, width, height)
}
export function enclosed(dark: Uint8Array, width: number, height: number) {
  const visited = dark.slice()
  const queue = new Int32Array(dark.length)
  const boxes: Box[] = []
  for (let start = 0; start < dark.length; start++) {
    if (visited[start]) continue
    let head = 0,
      tail = 0,
      minX = width,
      minY = height,
      maxX = 0,
      maxY = 0
    const add = (index: number) => {
      if (!visited[index]) {
        visited[index] = 1
        queue[tail++] = index
      }
    }
    add(start)
    while (head < tail) {
      const index = queue[head++]
      const x = index % width,
        y = Math.floor(index / width)
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      if (x > 0) add(index - 1)
      if (x + 1 < width) add(index + 1)
      if (y > 0) add(index - width)
      if (y + 1 < height) add(index + width)
    }
    const w = maxX + 1 - minX,
      h = maxY + 1 - minY
    if (
      !minX ||
      !minY ||
      maxX + 1 === width ||
      maxY + 1 === height ||
      w < 30 ||
      h < 22 ||
      tail < w * h * 0.47 ||
      tail < dark.length * 0.001 ||
      tail > dark.length * 0.7
    )
      continue
    const dx = Math.round(w * 0.13),
      dy = Math.round(h * 0.13)
    let letters = 0
    for (let y = minY + dy; y <= maxY - dy; y++)
      for (let x = minX + dx; x <= maxX - dx; x++) letters += dark[y * width + x]
    const fraction = letters / ((w - dx * 2) * (h - dy * 2))
    if (fraction < 0.01 || fraction > 0.38) continue
    boxes.push({
      x: (minX + dx) / width,
      y: (minY + dy) / height,
      w: (w - 2 * dx) / width,
      h: (h - 2 * dy) / height,
    })
  }
  return boxes.sort((a, b) => a.y - b.y || a.x - b.x).slice(0, 32)
}

export function crop(bitmap: HTMLCanvasElement, box: Box, vertical: boolean) {
  const { width, height } = bitmap
  const w = box.w * width,
    h = box.h * height
  const scale = Math.min(1, 2900 / Math.max(w, h))
  const context = canvas(w * scale, h * scale)
  context.drawImage(
    bitmap,
    box.x * width,
    box.y * height,
    w,
    h,
    0,
    0,
    context.canvas.width,
    context.canvas.height,
  )
  if (!vertical) return context.canvas
  const result = horizontal(context)
  if (result !== context.canvas) context.canvas.width = 0
  return result
}

// Tesseract's installed chi_tra model reads horizontal lines. For clearly
// separated vertical print, lay out the upright glyphs in right-to-left
// column order. Leave ambiguous crops for manual correction.
function horizontal(c: CanvasRenderingContext2D) {
  const { width, height } = c.canvas
  const dark = ink(c)
  function spans(length: number, filled: (i: number) => boolean, gap: number) {
    const ranges: number[][] = []
    for (let i = 0; i < length; i++) {
      if (!filled(i)) continue
      const prev = ranges[ranges.length - 1]
      if (!prev || i - prev[1] > gap) ranges.push([i, i + 1])
      else prev[1] = i + 1
    }
    return ranges.filter(([a, b]) => b - a >= 3)
  }
  const columns = spans(
    width,
    (x) => {
      for (let y = 0; y < height; y++) if (dark[y * width + x]) return true
      return false
    },
    Math.max(1, width * 0.02),
  )
  const rows = columns.reverse().map(([left, right]) => {
    const w = right - left
    const glyphs = spans(
      height,
      (y) => {
        for (let x = left; x < right; x++) if (dark[y * width + x]) return true
        return false
      },
      Math.max(1, w * 0.07),
    )
    return glyphs.flatMap(([top, bottom]) => {
      const count = Math.max(1, Math.round((bottom - top) / w))
      return Array.from({ length: count }, (_, i) => ({
        x: left,
        y: top + (i * (bottom - top)) / count,
        w,
        h: (bottom - top) / count,
      }))
    })
  })
  if (!rows.length || rows.length > 25 || rows.some((line) => !line.length || line.length > 60))
    return c.canvas
  const output = canvas(32 + Math.max(...rows.map((line) => line.length)) * 48, 20 + rows.length * 60)
  rows.forEach((line, y) =>
    line.forEach(({ x: left, y: top, w, h }, x) => {
      // Keep a short stroke such as 一 at its actual aspect ratio.
      const height = Math.min(44, (44 * h) / w)
      output.drawImage(c.canvas, left, top, w, h, x * 48 + 16, y * 60 + 12 + (44 - height) / 2, 44, height)
    }),
  )
  return output.canvas
}
