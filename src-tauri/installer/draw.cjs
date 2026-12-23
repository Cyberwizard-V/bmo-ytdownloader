// Turns the drawings next to this file into the bitmaps NSIS needs, one per Windows
// display scale. Needs Playwright: node src-tauri/installer/draw.cjs
const { chromium } = require("playwright");
const { readFileSync, writeFileSync } = require("fs");
const { join } = require("path");

const DRAWINGS = { side: [164, 314], header: [150, 57], "header-sad": [150, 57] };

/** A plain 24-bit bitmap: rows from bottom to top, each padded to 4 bytes. */
function bmp({ width, height, data }) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * height);
  out.write("BM");
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = 54 + (height - 1 - y) * row + x * 3;
      [out[to], out[to + 1], out[to + 2]] = [data[from + 2], data[from + 1], data[from]];
    }
  }
  return out;
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [name, [w, h]] of Object.entries(DRAWINGS)) {
    const svg = readFileSync(join(__dirname, `${name}.svg`), "utf8");
    for (const scale of [100, 125, 150, 200]) {
      const size = { width: Math.round((w * scale) / 100), height: Math.round((h * scale) / 100) };
      const data = await page.evaluate(async ({ svg, width, height }) => {
        const image = new Image();
        image.src = "data:image/svg+xml," + encodeURIComponent(svg.replace("<svg", `<svg width="${width}" height="${height}"`));
        await image.decode();
        const canvas = new OffscreenCanvas(width, height).getContext("2d");
        canvas.drawImage(image, 0, 0, width, height);
        return [...canvas.getImageData(0, 0, width, height).data];
      }, { svg, ...size });
      writeFileSync(join(__dirname, `${name}-${scale}.bmp`), bmp({ ...size, data }));
    }
  }
  await browser.close();
})();
