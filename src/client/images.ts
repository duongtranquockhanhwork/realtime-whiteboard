/**
 * Pictures are drawn again and saved as a new file before they go on the board. That makes them small enough to send
 * to everybody, and leaves behind what a photo knows about the place, the time and the camera.
 */
const MAX_SIDE = 1600;
const MAX_BYTES = 500 * 1024;

export interface Picture {
  image: Uint8Array;
  w: number;
  h: number;
}

/** Null if the browser cannot read the file as an image. */
export async function packPicture(file: Blob): Promise<Picture | null> {
  const source = await load(file);
  if (!source) return null;
  const { naturalWidth, naturalHeight } = source;
  for (let side = MAX_SIDE; side > 100; side *= 0.7) {
    const scale = Math.min(1, side / Math.max(naturalWidth, naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(naturalHeight * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    let blob = await encode(canvas, "image/webp");
    if (blob && blob.size > MAX_BYTES) {
      // Safari cannot write WebP and gives a PNG instead, which is far too big for a photo. JPEG needs a background.
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      blob = await encode(canvas, "image/jpeg");
    }
    if (blob && blob.size <= MAX_BYTES) {
      return { image: new Uint8Array(await blob.arrayBuffer()), w: canvas.width, h: canvas.height };
    }
  }
  return null;
}

async function load(file: Blob): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
