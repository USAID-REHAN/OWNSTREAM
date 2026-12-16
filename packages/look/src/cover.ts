/** The front of a game case for the 3D shelf, as a picture of 480 by 720 pixels. */

const WIDTH = 480;
const HEIGHT = 720;
const MARGIN = 34;

export interface CoverPicture {
  title: string;
  /** Null when there is no picture, or not yet. */
  image: HTMLImageElement | null;
  /** True when the picture is a real cover that already shows the name of the game. */
  hasTitle: boolean;
}

export function drawCover({ title, image, hasTitle }: CoverPicture): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const pen = canvas.getContext('2d');
  if (!pen) return canvas;
  const back = pen.createLinearGradient(0, 0, WIDTH * 0.6, HEIGHT);
  back.addColorStop(0, '#2a3347');
  back.addColorStop(1, '#0b0e16');
  pen.fillStyle = back;
  pen.fillRect(0, 0, WIDTH, HEIGHT);
  if (image) {
    // Fills the case without stretching the picture.
    const scale = Math.max(WIDTH / image.naturalWidth, HEIGHT / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    pen.drawImage(image, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
    if (hasTitle) return canvas;
  }
  writeTitle(pen, title);
  return canvas;
}

function writeTitle(pen: CanvasRenderingContext2D, title: string): void {
  const shade = pen.createLinearGradient(0, HEIGHT * 0.45, 0, HEIGHT);
  shade.addColorStop(0, 'transparent');
  shade.addColorStop(0.62, 'rgba(5,7,12,.86)');
  shade.addColorStop(1, 'rgba(5,7,12,.95)');
  pen.fillStyle = shade;
  pen.fillRect(0, HEIGHT * 0.45, WIDTH, HEIGHT * 0.55);

  pen.fillStyle = '#fff';
  pen.textBaseline = 'alphabetic';
  for (let size = 68; size >= 30; size -= 4) {
    pen.font = `760 ${size}px "Mona Sans Variable","Segoe UI",sans-serif`;
    const lines = breakLines(title, (text) => pen.measureText(text).width <= WIDTH - 2 * MARGIN);
    if (size > 30 && (lines.length > 4 || lines.some((line) => pen.measureText(line).width > WIDTH - 2 * MARGIN))) continue;
    const step = size * 1.08;
    lines.slice(0, 5).forEach((line, i, all) => pen.fillText(line, MARGIN, HEIGHT - MARGIN - 8 - (all.length - 1 - i) * step));
    return;
  }
}

/** Puts as many words on each line as fit. */
export function breakLines(text: string, fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const longer = lines.length > 0 ? `${lines.at(-1)} ${word}` : word;
    if (lines.length > 0 && fits(longer)) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}
