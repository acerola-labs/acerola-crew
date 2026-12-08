// Optional AI-generated assets (paintings, posters and the reception sign).
// GET /assets/manifest.json -> { wallArt: [{ id, kind, file, w, h, tiles, variant?, framed? }], brand: { signage?, mark? } }.
// If the manifest does not exist (or fails), the world carries on with procedural art only.

/** A loaded wall decoration (painting or poster). */
export interface WallArtAsset {
  id: string;
  kind: 'painting' | 'poster';
  img: HTMLImageElement;
  w: number;
  h: number;
  /** Width in tiles of the wall slot (paintings: 2 or 4; posters: 1). */
  tiles: number;
  /** Poster: equivalent procedural variant ('code', 'coffee'...). */
  variant?: string;
  /** Version with a ready-made frame (drawn in place of the procedural painting, at native size). */
  framed?: BrandAsset;
}

/** A loaded brand image with its pixel size. */
export interface BrandAsset {
  img: HTMLImageElement;
  w: number;
  h: number;
}

/** Everything the manifest provided, already loaded. */
export interface WorldAssets {
  wallArt: WallArtAsset[];
  signage?: BrandAsset;
  mark?: BrandAsset;
}

/** An image entry in the manifest. */
interface ManifestFile {
  file: string;
  w: number;
  h: number;
}

/** A wall-art entry in the manifest. */
type ManifestWallArt = ManifestFile & { id: string; kind: string; tiles?: number; variant?: string; framed?: ManifestFile };

/** Shape of /assets/manifest.json. */
interface Manifest {
  wallArt?: ManifestWallArt[];
  brand?: { signage?: ManifestFile; mark?: ManifestFile };
}

/** Painting wider than this (px) is assumed to need a 4-tile slot when the manifest gives no `tiles`. */
const WIDE_PAINTING_PX = 40;
const WIDE_PAINTING_TILES = 4;
const NARROW_PAINTING_TILES = 2;

/** Loads an image from /assets, resolving null on any failure or empty image. */
function loadImage(file: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = `/assets/${file.replace(/^\/+/, '')}`;
  });
}

/** Is the value a manifest image entry with a safe file path? */
function validFile(entry: unknown): entry is ManifestFile {
  if (!entry || typeof entry !== 'object') return false;
  const record = entry as Record<string, unknown>;
  return typeof record.file === 'string' && record.file.length > 0 && !record.file.includes('..');
}

/** Loads a brand image, or undefined when the entry is invalid or the image fails. */
async function loadBrand(entry: ManifestFile | undefined): Promise<BrandAsset | undefined> {
  if (!validFile(entry)) return undefined;
  const img = await loadImage(entry.file);
  return img ? { img, w: img.naturalWidth, h: img.naturalHeight } : undefined;
}

/** Slot width in tiles: from the manifest, or deduced (posters 1; wide paintings do not fit a 2-tile frame). */
function slotTiles(entry: ManifestWallArt, imageWidth: number): number {
  if (typeof entry.tiles === 'number' && entry.tiles > 0) return entry.tiles;
  if (entry.kind === 'poster') return 1;
  return imageWidth > WIDE_PAINTING_PX ? WIDE_PAINTING_TILES : NARROW_PAINTING_TILES;
}

/** Builds a wall-art asset from its loaded images, or null when the entry is not a painting/poster. */
function buildWallArt(entry: ManifestWallArt, img: HTMLImageElement | null, framed: HTMLImageElement | null): WallArtAsset | null {
  if (!img || (entry.kind !== 'painting' && entry.kind !== 'poster')) return null;
  return {
    id: String(entry.id),
    kind: entry.kind,
    img,
    w: img.naturalWidth,
    h: img.naturalHeight,
    tiles: slotTiles(entry, img.naturalWidth),
    variant: typeof entry.variant === 'string' ? entry.variant : undefined,
    framed: framed ? { img: framed, w: framed.naturalWidth, h: framed.naturalHeight } : undefined,
  };
}

/** Loads every wall-art image listed in the manifest (main image and optional framed version). */
async function loadWallArt(list: ManifestWallArt[]): Promise<WallArtAsset[]> {
  const images = await Promise.all(list.map((entry) => (validFile(entry) ? loadImage(entry.file) : Promise.resolve(null))));
  const framed = await Promise.all(list.map((entry) => (validFile(entry.framed) ? loadImage(entry.framed.file) : Promise.resolve(null))));
  const assets: WallArtAsset[] = [];
  list.forEach((entry, i) => {
    const asset = buildWallArt(entry, images[i], framed[i]);
    if (asset) assets.push(asset);
  });
  return assets;
}

/** Loads the optional world assets from the manifest, or null when there are none. */
export async function loadWorldAssets(signal?: AbortSignal): Promise<WorldAssets | null> {
  try {
    const res = await fetch('/assets/manifest.json', { signal, cache: 'no-cache' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    const manifest = (await res.json()) as Manifest;
    const wallArt = await loadWallArt(Array.isArray(manifest.wallArt) ? manifest.wallArt : []);
    const [signage, mark] = await Promise.all([loadBrand(manifest.brand?.signage), loadBrand(manifest.brand?.mark)]);
    if (!wallArt.length && !signage && !mark) return null;
    return { wallArt, signage, mark };
  } catch {
    return null;
  }
}
