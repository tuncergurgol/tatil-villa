function esc(expression: string): string {
  return expression.replaceAll(",", "\\,");
}

/**
 * Havuz mavisi dalgalanır, yeşil yaprak ve sıcak renkli çiçek hafif sallanır.
 * Üst logo bandı ve alttaki yazı kartı yerinde kalır.
 * displace bu ffmpeg sürümünde kaynak, x haritası ve y haritası olmak üzere üç giriş ister.
 */
function maskExpressions(): { water: string; plant: string; on: (cond: string) => string } {
  const water = esc(
    "gt(Y,H*0.34)*lt(Y,H*0.84)*gt(b(X,Y),r(X,Y)+45)*gt(b(X,Y),g(X,Y)+18)*gt(b(X,Y),140)*lt(r(X,Y),125)"
  );
  const leaf = esc("gt(g(X,Y),r(X,Y)+12)*gt(g(X,Y),b(X,Y)+8)*gt(g(X,Y),50)");
  const flower = esc(
    "(gt(r(X,Y),165)*gt(r(X,Y),g(X,Y)+55)*gt(r(X,Y),b(X,Y)+55))+(gt(r(X,Y),185)*gt(g(X,Y),165)*lt(b(X,Y),95)*gt(r(X,Y)+g(X,Y),b(X,Y)*2+170))"
  );
  const plant = esc(
    `gt(Y,H*0.06)*lt(Y,H*0.84)*(${leaf.replaceAll("\\,", ",")}+${flower.replaceAll("\\,", ",")})`
  );
  const on = (cond: string) => `if(${cond}\\,255\\,0)`;
  return { water, plant, on };
}

/** Renk maskesi kare başına değil, fotoğraf başına bir kez üretilir. */
export function livingPhotoMaskGraph(width: number, height: number): string {
  const { water, plant, on } = maskExpressions();
  const fit = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
  const plantOn = on(`gt(${plant}\\,0)`);
  return [
    `[0:v]${fit},format=rgb24,split=2[wm][pm]`,
    `[wm]geq=r=${on(water)}:g=${on(water)}:b=${on(water)}[wmask]`,
    `[pm]geq=r=${plantOn}:g=${plantOn}:b=${plantOn}[pmask]`,
  ].join(";");
}

export function livingPhotoGraph(width: number, height: number): string {
  const fit = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
  return [
    `[0:v]${fit},format=rgb24,split=4[base][ws][ss][still]`,
    `[1:v]scale=${width}:${height},format=gbrp[wmask]`,
    `[2:v]scale=${width}:${height},format=gbrp[pmask]`,
    `[3:v]scale=${width}:${height},format=gray[wx]`,
    `[4:v]scale=${width}:${height},format=gray[wy]`,
    `[5:v]scale=${width}:${height},format=gray[sx]`,
    `[6:v]scale=${width}:${height},format=gray[sy]`,
    `[ws][wx][wy]displace=edge=smear[waved]`,
    `[ss][sx][sy]displace=edge=smear[swayed]`,
    `[base][waved][wmask]maskedmerge[mid]`,
    `[mid][swayed][pmask]maskedmerge,format=rgb24[bg]`,
  ].join(";");
}

function grayWave(
  width: number,
  height: number,
  fps: number,
  expression: string
): string {
  const safe = expression.replaceAll(",", "\\,");
  return `color=c=gray:s=${width}x${height}:r=${fps},format=gray,geq=lum='${safe}'`;
}

export function livingPhotoMaps(width: number, height: number, fps: number): string[] {
  const mapW = 360;
  const mapH = Math.max(2, Math.round((mapW * height) / width));
  const scale = width / mapW;
  const waterSpeed = Math.max(2, fps / 9);
  const swaySpeed = Math.max(4, fps / 4);
  const yRipple = (12 / scale).toFixed(3);
  const xRipple = (26 / scale).toFixed(3);
  const yCross = (18 / scale).toFixed(3);
  const ySway = (34 / scale).toFixed(3);
  const xSway = (42 / scale).toFixed(3);
  const gate = `min(1,max(0,(X/${mapW}-0.8)/0.12))`;
  return [
    grayWave(
      mapW,
      mapH,
      fps,
      `128+(1.2*sin(Y/${yRipple}+N/${waterSpeed.toFixed(2)})+0.4*sin(X/${xRipple}+N/${(waterSpeed * 1.4).toFixed(2)}))*(${gate})`
    ),
    grayWave(
      mapW,
      mapH,
      fps,
      `128+(0.7*sin(X/${yCross}+N/${(waterSpeed * 1.15).toFixed(2)}))*(${gate})`
    ),
    grayWave(
      mapW,
      mapH,
      fps,
      `128+(0.6*sin(Y/${ySway}+N/${swaySpeed.toFixed(2)}))*(${gate})`
    ),
    grayWave(
      mapW,
      mapH,
      fps,
      `128+(0.35*sin(X/${xSway}+N/${(swaySpeed * 1.2).toFixed(2)}))*(${gate})`
    ),
  ];
}
