// 写実寄りの生成テクスチャ (外部画像なし)。
// 各素材は色マップ + 凹凸マップ (バンプ/粗さ兼用) の2枚を canvas で生成し、
// 共有・再利用する。色マップは白寄りに作ってあり、インスタンス色や
// マテリアル色 (壁色・屋根色・壁紙色) が質感の上にかかる。
// world はテクスチャ1枚が覆う実寸 (m)。インスタンシング時は
// シェーダーでインスタンスの実寸からUV繰り返しを決めるため、
// 壁の大きさが変わってもレンガや板の実寸が保たれる。

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.min(arr.length - 1, Math.floor(r() * arr.length))];

// 品質設定。スマホでは解像度・描画密度・異方性を落とし、凹凸は色マップを
// 共有して生成とGPU転送を半分にする。PCでは従来の質を保つ。
// app.js のブートストラップが最初に setSurfaceQuality を呼ぶ。
let SURFACE_QUALITY = { sizeScale: 1, density: 1, anisotropy: 4,
  sharedBump: false, cacheLimit: 40, materialLimit: 220 };
export function setSurfaceQuality(q) {
  SURFACE_QUALITY = { ...SURFACE_QUALITY, ...(q || {}) };
}
export function surfaceQuality() { return { ...SURFACE_QUALITY }; }
const densityCount = (n) => Math.max(1, Math.round(n * SURFACE_QUALITY.density));

function speckle(ctx, w, h, r, count, colors, maxSize, alpha) {
  count = densityCount(count);
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (0.4 + r() * 0.6);
    ctx.fillStyle = pick(r, colors);
    const s = 0.6 + r() * maxSize;
    ctx.fillRect(r() * w, r() * h, s, s * (0.5 + r()));
  }
  ctx.globalAlpha = 1;
}
function blotches(ctx, w, h, r, count, colors, alpha) {
  count = densityCount(count);
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (0.4 + r() * 0.6);
    ctx.fillStyle = pick(r, colors);
    ctx.beginPath();
    ctx.ellipse(r() * w, r() * h, 14 + r() * 52, 10 + r() * 36, r() * 3, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
// 木目: 縦方向のうねる線 + 節。x0..x1 の板1枚分。
function woodGrain(ctx, x0, x1, h, r, dark, light, vertical) {
  const lines = 9;
  for (let i = 0; i < lines; i++) {
    const t = (i + r() * 0.7) / lines;
    ctx.strokeStyle = r() < 0.72 ? dark : light;
    ctx.globalAlpha = 0.16 + r() * 0.3;
    ctx.lineWidth = 0.7 + r() * 1.6;
    ctx.beginPath();
    const phase = r() * 9, amp = 1 + r() * 2.4;
    for (let s = 0; s <= 12; s++) {
      const u = s / 12;
      const off = Math.sin(u * 5 + phase) * amp;
      const px = vertical ? x0 + (x1 - x0) * t + off : u * (x1 - x0) + x0;
      const py = vertical ? u * h : (x1 - x0) * 0 + t * h + off;
      if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (r() < 0.55) { // 節
    const kx = x0 + (x1 - x0) * (0.25 + r() * 0.5);
    const ky = r() * h;
    for (let ring = 4; ring >= 1; ring--) {
      ctx.globalAlpha = 0.32;
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(kx, ky, ring * 1.7, ring * 2.6, 0, 0, 7);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.ellipse(kx, ky, 1.8, 2.8, 0, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function paintBrick(ctx, w, h, bump) {
  const r = rng(1101);
  ctx.fillStyle = bump ? '#6e6e6e' : '#ddd2c2'; // 目地
  ctx.fillRect(0, 0, w, h);
  const rows = 14, bh = h / rows, bw = w / 8, mortar = Math.max(2, h * 0.012);
  const faces = bump
    ? ['#c8c8c8', '#bcbcbc', '#d2d2d2', '#b2b2b2', '#c2c2c2']
    : ['#c69a7c', '#bb8a6c', '#cfa582', '#b3805f', '#c99f83', '#a9765a'];
  for (let row = 0; row < rows; row++) {
    const off = row % 2 ? -bw / 2 : 0;
    for (let col = -1; col < 9; col++) {
      const x = col * bw + off, y = row * bh;
      ctx.fillStyle = pick(r, faces);
      ctx.fillRect(x + mortar / 2, y + mortar / 2, bw - mortar, bh - mortar);
      // 焼きむらと面の粗さ
      blotches(ctx, bw, bh, r, 2,
        bump ? ['#a8a8a8', '#e0e0e0'] : ['#a06a4c', '#e0b894', '#8f5f45'], 0.16);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + mortar / 2, y + mortar / 2, bw - mortar, bh - mortar);
      ctx.clip();
      ctx.translate(x, y);
      speckle(ctx, bw, bh, r, 26,
        bump ? ['#9a9a9a', '#e8e8e8'] : ['#8a5a3e', '#e8c49c', '#6e4630'], 1.8, 0.35);
      ctx.restore();
      // 上辺ハイライト・下辺影 (面取り)
      ctx.fillStyle = bump ? '#e6e6e6' : 'rgba(255,238,220,.5)';
      ctx.fillRect(x + mortar / 2, y + mortar / 2, bw - mortar, 1.4);
      ctx.fillStyle = bump ? '#8a8a8a' : 'rgba(90,52,34,.45)';
      ctx.fillRect(x + mortar / 2, y + bh - mortar / 2 - 1.6, bw - mortar, 1.6);
      if (!bump && r() < 0.06) { // 焦げたレンガ
        ctx.fillStyle = 'rgba(70,44,34,.5)';
        ctx.fillRect(x + mortar / 2, y + mortar / 2, bw - mortar, bh - mortar);
      }
    }
  }
}

function paintWoodBoards(ctx, w, h, bump) {
  const r = rng(2202);
  const boards = 6, bw = w / boards;
  for (let b = 0; b < boards; b++) {
    const x = b * bw;
    ctx.fillStyle = bump
      ? pick(r, ['#c2c2c2', '#b8b8b8', '#cacaca'])
      : pick(r, ['#cfa87e', '#c49a6e', '#d8b48a', '#bb8f62']);
    ctx.fillRect(x, 0, bw, h);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, 0, bw, h); ctx.clip();
    ctx.translate(x, 0);
    woodGrain(ctx, 2, bw - 2, h, r,
      bump ? '#8f8f8f' : '#8a6238', bump ? '#e2e2e2' : '#ecd3a4', true);
    speckle(ctx, bw, h, r, 40,
      bump ? ['#a0a0a0', '#dedede'] : ['#9a7040', '#e8cca0'], 1.4, 0.25);
    ctx.restore();
    // 板の継ぎ目と押さえ縁 (目板)
    ctx.fillStyle = bump ? '#5f5f5f' : 'rgba(80,52,28,.85)';
    ctx.fillRect(x - 1.2, 0, 2.4, h);
    ctx.fillStyle = bump ? '#d8d8d8' : 'rgba(255,240,214,.4)';
    ctx.fillRect(x + 1.2, 0, 1.4, h);
    // 釘
    for (const ny of [h * 0.08, h * 0.92]) {
      ctx.fillStyle = bump ? '#e8e8e8' : '#6a5a4a';
      ctx.beginPath(); ctx.arc(x + bw / 2, ny, 1.7, 0, 7); ctx.fill();
    }
  }
}

function paintPlaster(ctx, w, h, bump) {
  const r = rng(3303);
  ctx.fillStyle = bump ? '#c4c4c4' : '#f0eadf';
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, r, 26,
    bump ? ['#aeaeae', '#d8d8d8', '#b8b8b8'] : ['#e2dac8', '#f7f2e4', '#d8cfba'], 0.35);
  // こて跡の弧
  for (let i = 0; i < 34; i++) {
    ctx.strokeStyle = bump ? '#a4a4a4' : '#ddd2bc';
    ctx.globalAlpha = 0.16 + r() * 0.2;
    ctx.lineWidth = 3 + r() * 7;
    ctx.beginPath();
    ctx.arc(r() * w, r() * h, 18 + r() * 46, r() * 3, r() * 2 + 0.6);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  speckle(ctx, w, h, r, 2600,
    bump ? ['#9c9c9c', '#e4e4e4'] : ['#cbbfa4', '#fffaf0', '#b8a888'], 1.5, 0.4);
  // 細いひび
  for (let i = 0; i < 5; i++) {
    ctx.strokeStyle = bump ? '#7a7a7a' : 'rgba(140,124,100,.55)';
    ctx.lineWidth = 0.8;
    let x = r() * w, y = r() * h;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) { x += (r() - 0.5) * 26; y += r() * 18; ctx.lineTo(x, y); }
    ctx.stroke();
  }
}

function paintStone(ctx, w, h, bump) {
  const r = rng(4404);
  ctx.fillStyle = bump ? '#666' : '#a99f8e'; // 継ぎ目
  ctx.fillRect(0, 0, w, h);
  const rows = 5, rh = h / rows;
  for (let row = 0; row < rows; row++) {
    let x = row % 2 ? -w * 0.12 : 0;
    while (x < w) {
      const sw = w * (0.2 + r() * 0.16);
      const y = row * rh, pad = 3 + r() * 2;
      ctx.fillStyle = bump
        ? pick(r, ['#c6c6c6', '#b8b8b8', '#d0d0d0', '#acacac'])
        : pick(r, ['#c9c0ae', '#bdb29c', '#d3c9b6', '#b2a68e', '#c4b8a2']);
      ctx.beginPath();
      ctx.roundRect(x + pad, y + pad, sw - pad * 2, rh - pad * 2, 9);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x + pad, y + pad, sw - pad * 2, rh - pad * 2, 9);
      ctx.clip();
      ctx.translate(x, y);
      speckle(ctx, sw, rh, r, 90,
        bump ? ['#989898', '#e2e2e2'] : ['#978a72', '#e6dcc4', '#7e7260'], 2, 0.4);
      blotches(ctx, sw, rh, r, 3,
        bump ? ['#a8a8a8', '#dcdcdc'] : ['#a89a80', '#e0d4ba'], 0.25);
      if (!bump && r() < 0.3) { // 苔っぽい汚れ
        blotches(ctx, sw, rh, r, 2, ['#8a9a72'], 0.18);
      }
      ctx.restore();
      ctx.strokeStyle = bump ? '#e4e4e4' : 'rgba(255,250,238,.45)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(x + pad + 1, y + pad + 1, sw - pad * 2 - 2, rh - pad * 2 - 2, 8);
      ctx.stroke();
      x += sw;
    }
  }
}

function paintTile(ctx, w, h, bump) {
  const r = rng(5505);
  const rows = 6, cols = 8, rh = h / rows, cw = w / cols;
  ctx.fillStyle = bump ? '#8a8a8a' : '#9a6a52';
  ctx.fillRect(0, 0, w, h);
  for (let row = 0; row < rows; row++) {
    const y = row * rh;
    for (let col = 0; col < cols; col++) {
      const x = col * cw;
      // 筒瓦の丸み: 横方向グラデーション
      const grad = ctx.createLinearGradient(x, 0, x + cw, 0);
      if (bump) {
        grad.addColorStop(0, '#7c7c7c'); grad.addColorStop(0.5, '#e8e8e8');
        grad.addColorStop(1, '#7c7c7c');
      } else {
        const base = pick(r, ['#c98a68', '#bd7c5c', '#d29472', '#b27254']);
        grad.addColorStop(0, '#8a5a42'); grad.addColorStop(0.5, base);
        grad.addColorStop(1, '#8a5a42');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cw, rh);
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, cw, rh); ctx.clip();
      ctx.translate(x, y);
      speckle(ctx, cw, rh, r, 22,
        bump ? ['#a8a8a8', '#f0f0f0'] : ['#7e4e36', '#e8b48c'], 1.6, 0.3);
      ctx.restore();
    }
    // 瓦の重なりの影と下端ハイライト
    const shadow = ctx.createLinearGradient(0, y + rh * 0.72, 0, y + rh);
    shadow.addColorStop(0, 'rgba(0,0,0,0)');
    shadow.addColorStop(1, bump ? 'rgba(40,40,40,.85)' : 'rgba(60,32,20,.55)');
    ctx.fillStyle = shadow;
    ctx.fillRect(0, y + rh * 0.72, w, rh * 0.28);
    ctx.fillStyle = bump ? '#f2f2f2' : 'rgba(255,226,200,.5)';
    ctx.fillRect(0, y + rh - 2.2, w, 1.6);
  }
}

function paintShingle(ctx, w, h, bump) {
  const r = rng(6606);
  const rows = 8, cols = 6, rh = h / rows, cw = w / cols;
  ctx.fillStyle = bump ? '#5c5c5c' : '#6e5238';
  ctx.fillRect(0, 0, w, h);
  for (let row = 0; row < rows; row++) {
    const y = row * rh, off = row % 2 ? -cw / 2 : 0;
    for (let col = -1; col < cols + 1; col++) {
      const x = col * cw + off;
      ctx.fillStyle = bump
        ? pick(r, ['#bcbcbc', '#aeaeae', '#c6c6c6'])
        : pick(r, ['#b08a5e', '#a07a50', '#ba9668', '#96714a']);
      ctx.fillRect(x + 1.2, y, cw - 2.4, rh + 3);
      ctx.save();
      ctx.beginPath(); ctx.rect(x + 1.2, y, cw - 2.4, rh + 3); ctx.clip();
      ctx.translate(x, y);
      woodGrain(ctx, 3, cw - 3, rh + 4, r,
        bump ? '#8a8a8a' : '#74522e', bump ? '#dedede' : '#d8b47e', true);
      ctx.restore();
      ctx.fillStyle = bump ? 'rgba(30,30,30,.8)' : 'rgba(52,34,18,.6)';
      ctx.fillRect(x + 1.2, y + rh - 2.6, cw - 2.4, 2.6);
    }
  }
}

function paintMetal(ctx, w, h, bump) {
  const r = rng(7707);
  ctx.fillStyle = bump ? '#c8c8c8' : '#d4d9de';
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, r, 18,
    bump ? ['#b4b4b4', '#dcdcdc'] : ['#bcc4cc', '#e6ebef', '#aeb8c0'], 0.3);
  // 縦の雨筋・擦れ
  for (let i = 0; i < 46; i++) {
    ctx.strokeStyle = bump ? '#a8a8a8' : pick(r, ['#a8b2ba', '#eef2f5']);
    ctx.globalAlpha = 0.12 + r() * 0.22;
    ctx.lineWidth = 0.8 + r() * 2;
    const x = r() * w;
    ctx.beginPath(); ctx.moveTo(x, r() * h * 0.4);
    ctx.lineTo(x + (r() - 0.5) * 4, h * (0.5 + r() * 0.5));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  speckle(ctx, w, h, r, 700,
    bump ? ['#a0a0a0', '#e6e6e6'] : ['#98a4ac', '#f4f7f9'], 1.3, 0.3);
  // 立ちはぜ (継ぎ目リブ)
  const seams = 6, sw = w / seams;
  for (let s = 0; s <= seams; s++) {
    const x = s * sw;
    ctx.fillStyle = bump ? '#f0f0f0' : '#eef2f5';
    ctx.fillRect(x - 2.4, 0, 4.8, h);
    ctx.fillStyle = bump ? '#6a6a6a' : 'rgba(70,82,92,.65)';
    ctx.fillRect(x + 2.4, 0, 2, h);
    ctx.fillRect(x - 4.4, 0, 2, h);
    for (let y = 14; y < h; y += 42) { // ビス
      ctx.fillStyle = bump ? '#ffffff' : '#7c8892';
      ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 7); ctx.fill();
    }
  }
}

function floorPlanks(dark) {
  return (ctx, w, h, bump) => {
    const r = rng(dark ? 8808 : 9909);
    const rows = 6, rh = h / rows;
    for (let row = 0; row < rows; row++) {
      const y = row * rh;
      let x = -(r() * w * 0.4);
      while (x < w) {
        const pw = w * (0.42 + r() * 0.3);
        ctx.fillStyle = bump
          ? pick(r, ['#c4c4c4', '#bababa', '#cecece'])
          : dark
            ? pick(r, ['#9a7350', '#8a6544', '#a67e58', '#7e5c3e'])
            : pick(r, ['#dcb98c', '#d2ac7a', '#e4c496', '#c8a06e']);
        ctx.fillRect(x, y, pw, rh);
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, pw, rh); ctx.clip();
        ctx.translate(x, y);
        // 横方向の木目
        for (let i = 0; i < 8; i++) {
          ctx.strokeStyle = bump ? '#909090'
            : (r() < 0.7 ? (dark ? '#5f4126' : '#a87c4c') : '#f0d8ae');
          ctx.globalAlpha = 0.16 + r() * 0.28;
          ctx.lineWidth = 0.7 + r() * 1.5;
          const gy = (i + r() * 0.7) / 8 * rh, phase = r() * 9;
          ctx.beginPath();
          for (let s = 0; s <= 12; s++) {
            const u = s / 12;
            const px = u * pw, py = gy + Math.sin(u * 6 + phase) * 1.6;
            if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        if (r() < 0.4) { // 節
          const kx = pw * (0.2 + r() * 0.6), ky = rh * (0.3 + r() * 0.4);
          for (let ring = 3; ring >= 1; ring--) {
            ctx.globalAlpha = 0.35;
            ctx.strokeStyle = bump ? '#888' : (dark ? '#4e341e' : '#8a6238');
            ctx.beginPath();
            ctx.ellipse(kx, ky, ring * 2.6, ring * 1.6, 0, 0, 7);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
        ctx.restore();
        // 板の継ぎ目
        ctx.fillStyle = bump ? '#585858' : 'rgba(74,50,28,.8)';
        ctx.fillRect(x + pw - 1.4, y, 2.8, rh);
        x += pw;
      }
      ctx.fillStyle = bump ? '#585858' : 'rgba(74,50,28,.85)';
      ctx.fillRect(0, y + rh - 1.4, w, 2.8);
      ctx.fillStyle = bump ? '#e8e8e8' : 'rgba(255,244,220,.35)';
      ctx.fillRect(0, y, w, 1.2);
    }
  };
}

function paintParquet(ctx, w, h, bump) {
  const r = rng(1111);
  const blocks = 4, bs = w / blocks;
  for (let by = 0; by < blocks; by++) {
    for (let bx = 0; bx < blocks; bx++) {
      const horizontal = (bx + by) % 2 === 0;
      const strips = 5, ss = bs / strips;
      for (let s = 0; s < strips; s++) {
        ctx.fillStyle = bump
          ? pick(r, ['#c2c2c2', '#b6b6b6', '#cbcbcb'])
          : pick(r, ['#d8b484', '#caa472', '#e0be90', '#c09a66']);
        if (horizontal) ctx.fillRect(bx * bs, by * bs + s * ss, bs, ss);
        else ctx.fillRect(bx * bs + s * ss, by * bs, ss, bs);
        ctx.save();
        ctx.beginPath();
        if (horizontal) ctx.rect(bx * bs, by * bs + s * ss, bs, ss);
        else ctx.rect(bx * bs + s * ss, by * bs, ss, bs);
        ctx.clip();
        speckle(ctx, w, h, r, 14,
          bump ? ['#9a9a9a', '#e2e2e2'] : ['#a87c4c', '#f0d8ae'], 1.4, 0.3);
        ctx.restore();
        ctx.fillStyle = bump ? '#5e5e5e' : 'rgba(80,54,30,.75)';
        if (horizontal) ctx.fillRect(bx * bs, by * bs + s * ss + ss - 1.2, bs, 2.4);
        else ctx.fillRect(bx * bs + s * ss + ss - 1.2, by * bs, 2.4, bs);
      }
      ctx.strokeStyle = bump ? '#4e4e4e' : 'rgba(70,46,24,.9)';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(bx * bs + 1, by * bs + 1, bs - 2, bs - 2);
    }
  }
}

function paintStoneFloor(ctx, w, h, bump) {
  const r = rng(1212);
  ctx.fillStyle = bump ? '#5a5a5a' : '#8f8a80';
  ctx.fillRect(0, 0, w, h);
  const tiles = 2, ts = w / tiles;
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const x = tx * ts, y = ty * ts, pad = 3;
      ctx.fillStyle = bump
        ? pick(r, ['#c8c8c8', '#bebebe', '#d2d2d2'])
        : pick(r, ['#d8d4ca', '#cfc9bc', '#e0dcd2', '#c6c0b2']);
      ctx.fillRect(x + pad, y + pad, ts - pad * 2, ts - pad * 2);
      ctx.save();
      ctx.beginPath(); ctx.rect(x + pad, y + pad, ts - pad * 2, ts - pad * 2); ctx.clip();
      ctx.translate(x, y);
      blotches(ctx, ts, ts, r, 8,
        bump ? ['#aeaeae', '#dedede'] : ['#b8b2a2', '#ece8de'], 0.3);
      // 石の脈
      for (let i = 0; i < 5; i++) {
        ctx.strokeStyle = bump ? '#9a9a9a' : 'rgba(150,144,130,.5)';
        ctx.lineWidth = 0.8 + r();
        let px = r() * ts, py = 0;
        ctx.beginPath(); ctx.moveTo(px, py);
        while (py < ts) { px += (r() - 0.5) * 30; py += 14 + r() * 20; ctx.lineTo(px, py); }
        ctx.stroke();
      }
      speckle(ctx, ts, ts, r, 500,
        bump ? ['#a4a4a4', '#e6e6e6'] : ['#a8a294', '#f4f0e6'], 1.4, 0.35);
      ctx.restore();
    }
  }
}

function paintCloth(ctx, w, h, bump) {
  const r = rng(1313);
  ctx.fillStyle = bump ? '#bcbcbc' : '#f2ede2';
  ctx.fillRect(0, 0, w, h);
  // 織り目
  const step = 3;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const over = ((x + y) / step) % 2 === 0;
      ctx.fillStyle = bump
        ? (over ? '#d4d4d4' : '#a2a2a2')
        : (over ? 'rgba(255,252,244,.85)' : 'rgba(206,196,176,.85)');
      ctx.fillRect(x, y, step - 0.6, step - 0.6);
    }
  }
  // さりげない菱形模様
  ctx.strokeStyle = bump ? '#9c9c9c' : 'rgba(190,176,152,.5)';
  ctx.lineWidth = 1.4;
  const d = w / 4;
  for (let i = -1; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(i * d, 0); ctx.lineTo(i * d + h / 2, h);
    ctx.moveTo(i * d, 0); ctx.lineTo(i * d - h / 2, h);
    ctx.stroke();
  }
  speckle(ctx, w, h, r, 500,
    bump ? ['#a8a8a8', '#e0e0e0'] : ['#d8cdb6', '#fffdf6'], 1.2, 0.3);
}

function paintAsphalt(ctx, w, h, bump) {
  const r = rng(1414);
  ctx.fillStyle = bump ? '#b0b0b0' : '#565a5e';
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, r, 22,
    bump ? ['#9a9a9a', '#c4c4c4'] : ['#484c50', '#64686c', '#3f4347'], 0.4);
  // 骨材
  speckle(ctx, w, h, r, 5200,
    bump ? ['#7e7e7e', '#e8e8e8', '#a8a8a8']
      : ['#8b9094', '#3a3e42', '#a8adb0', '#6e7276', '#c2c6c8'], 2.6, 0.75);
  // ひび割れ
  for (let i = 0; i < 7; i++) {
    ctx.strokeStyle = bump ? '#484848' : 'rgba(28,30,33,.8)';
    ctx.lineWidth = 1 + r() * 1.4;
    let x = r() * w, y = r() * h;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 9; s++) {
      x += (r() - 0.35) * 34; y += (r() - 0.5) * 26;
      ctx.lineTo(x, y);
      if (r() < 0.4) { // 枝
        ctx.moveTo(x, y);
        ctx.lineTo(x + (r() - 0.5) * 30, y + (r() - 0.5) * 30);
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
  // 補修跡 (タール継ぎ)
  ctx.strokeStyle = bump ? '#6a6a6a' : 'rgba(34,36,39,.75)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.68);
  for (let x = 0; x <= w; x += 24) ctx.lineTo(x, h * 0.68 + Math.sin(x / 40) * 5);
  ctx.stroke();
}

function paintSidewalk(ctx, w, h, bump) {
  const r = rng(1515);
  ctx.fillStyle = bump ? '#5e5e5e' : '#8d897e';
  ctx.fillRect(0, 0, w, h);
  const cols = 2, rows = 4, cw = w / cols, rh = h / rows;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw, y = row * rh, pad = 3;
      ctx.fillStyle = bump
        ? pick(r, ['#c6c6c6', '#bcbcbc', '#cecece'])
        : pick(r, ['#cfccc2', '#c4c0b4', '#d8d4c8', '#bab6aa']);
      ctx.fillRect(x + pad, y + pad, cw - pad * 2, rh - pad * 2);
      ctx.save();
      ctx.beginPath(); ctx.rect(x + pad, y + pad, cw - pad * 2, rh - pad * 2); ctx.clip();
      ctx.translate(x, y);
      blotches(ctx, cw, rh, r, 5,
        bump ? ['#aeaeae', '#dcdcdc'] : ['#aaa69a', '#e4e0d2', '#98948a'], 0.3);
      speckle(ctx, cw, rh, r, 700,
        bump ? ['#a0a0a0', '#e4e4e4'] : ['#9c988c', '#ece8da', '#7e7a6e'], 1.7, 0.45);
      ctx.restore();
      ctx.fillStyle = bump ? '#e2e2e2' : 'rgba(255,252,240,.4)';
      ctx.fillRect(x + pad, y + pad, cw - pad * 2, 1.6);
    }
  }
}

function paintPlaza(ctx, w, h, bump) {
  const r = rng(1616);
  ctx.fillStyle = bump ? '#565656' : '#7d7466'; // 目地
  ctx.fillRect(0, 0, w, h);
  const cols = 6, rows = 6, cw = w / cols, rh = h / rows;
  for (let row = 0; row < rows; row++) {
    const off = row % 2 ? -cw / 2 : 0;
    for (let col = -1; col < cols + 1; col++) {
      const x = col * cw + off, y = row * rh, pad = 3.4;
      ctx.fillStyle = bump
        ? pick(r, ['#c8c8c8', '#bababa', '#d4d4d4', '#b0b0b0'])
        : pick(r, ['#cbbca4', '#bfae94', '#d6c8ae', '#b3a284', '#c8b498']);
      ctx.beginPath();
      ctx.roundRect(x + pad, y + pad, cw - pad * 2, rh - pad * 2, 10);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x + pad, y + pad, cw - pad * 2, rh - pad * 2, 10);
      ctx.clip();
      ctx.translate(x, y);
      speckle(ctx, cw, rh, r, 110,
        bump ? ['#9c9c9c', '#e6e6e6'] : ['#97876c', '#e8dcc2', '#7e6f56'], 2, 0.45);
      // 摩耗で中央が光る
      const grad = ctx.createRadialGradient(cw / 2, rh / 2, 2, cw / 2, rh / 2, cw / 2);
      grad.addColorStop(0, bump ? 'rgba(240,240,240,.55)' : 'rgba(255,246,226,.4)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, rh);
      ctx.restore();
    }
  }
}

function paintGravel(ctx, w, h, bump) {
  const r = rng(1717);
  ctx.fillStyle = bump ? '#8c8c8c' : '#9a8a72'; // 土
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, r, 20,
    bump ? ['#7c7c7c', '#9c9c9c'] : ['#87765e', '#aa9a7e', '#7a6a54'], 0.4);
  for (let i = 0; i < densityCount(950); i++) {
    const x = r() * w, y = r() * h, s = 2 + r() * 5.5;
    ctx.fillStyle = bump ? 'rgba(40,40,40,.55)' : 'rgba(70,58,44,.5)';
    ctx.beginPath(); ctx.ellipse(x + 1, y + 1.6, s, s * 0.72, r() * 3, 0, 7); ctx.fill();
    ctx.fillStyle = bump
      ? pick(r, ['#c9c9c9', '#b4b4b4', '#d8d8d8', '#a4a4a4'])
      : pick(r, ['#c2b49a', '#a99a80', '#d2c4a8', '#95876e', '#b8a888']);
    ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.72, r() * 3, 0, 7); ctx.fill();
    ctx.fillStyle = bump ? 'rgba(255,255,255,.6)' : 'rgba(255,250,238,.45)';
    ctx.beginPath(); ctx.ellipse(x - s * 0.3, y - s * 0.3, s * 0.4, s * 0.26, 0, 0, 7); ctx.fill();
  }
  speckle(ctx, w, h, r, 1600,
    bump ? ['#787878', '#c8c8c8'] : ['#7e6f58', '#c8b898'], 1.6, 0.5);
}

function paintGrass(ctx, w, h, bump) {
  const r = rng(1818);
  ctx.fillStyle = bump ? '#a8a8a8' : '#7fae62';
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, r, 24,
    bump ? ['#989898', '#b8b8b8'] : ['#6f9e54', '#93c074', '#87b868', '#a8b06a'], 0.4);
  for (let i = 0; i < densityCount(4200); i++) {
    const x = r() * w, y = r() * h, len = 3 + r() * 6;
    ctx.strokeStyle = bump
      ? pick(r, ['#c8c8c8', '#8a8a8a', '#e0e0e0'])
      : pick(r, ['#5f9448', '#8fc46e', '#a8d488', '#6fa854']);
    ctx.globalAlpha = 0.5 + r() * 0.5;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (r() - 0.5) * 3, y - len * 0.6, x + (r() - 0.5) * 5, y - len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function paintCanvas(ctx, w, h, bump) {
  const r = rng(1919);
  ctx.fillStyle = bump ? '#c0c0c0' : '#f4ecdc';
  ctx.fillRect(0, 0, w, h);
  const step = 4;
  for (let y = 0; y < h; y += step) {
    ctx.fillStyle = bump ? 'rgba(120,120,120,.5)' : 'rgba(196,180,152,.55)';
    ctx.fillRect(0, y, w, 1.2);
  }
  for (let x = 0; x < w; x += step) {
    ctx.fillStyle = bump ? 'rgba(230,230,230,.45)' : 'rgba(255,252,244,.6)';
    ctx.fillRect(x, 0, 1.2, h);
  }
  // 縫い目
  ctx.strokeStyle = bump ? '#7a7a7a' : 'rgba(160,140,110,.8)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  for (const y of [h * 0.33, h * 0.66]) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  ctx.setLineDash([]);
  blotches(ctx, w, h, r, 10,
    bump ? ['#aeaeae', '#d2d2d2'] : ['#e2d4ba', '#fffaf0'], 0.3);
  speckle(ctx, w, h, r, 700,
    bump ? ['#a0a0a0', '#e2e2e2'] : ['#cbb894', '#fffdf4'], 1.3, 0.3);
}


function paintRooftop(ctx, w, h, bump) {
  // 平面型屋根 (陸屋根) の防水面: シートの継ぎ目、補修パッチ、粒状の表面
  const r = rng(2020);
  ctx.fillStyle = bump ? '#9a9a9a' : '#b8b4ac';
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, r, 16,
    bump ? ['#8a8a8a', '#aaaaaa'] : ['#a8a49c', '#c6c2ba', '#9c988f'], 0.35);
  // 防水シートの継ぎ目 (縦横)
  for (const x of [0, w / 3, (2 * w) / 3]) {
    ctx.fillStyle = bump ? '#6e6e6e' : 'rgba(90,88,82,.75)';
    ctx.fillRect(x, 0, 3, h);
    ctx.fillStyle = bump ? '#c8c8c8' : 'rgba(240,238,232,.55)';
    ctx.fillRect(x + 3, 0, 2, h);
  }
  for (const y of [0, h / 2]) {
    ctx.fillStyle = bump ? '#747474' : 'rgba(96,94,88,.65)';
    ctx.fillRect(0, y, w, 3);
    ctx.fillStyle = bump ? '#c2c2c2' : 'rgba(240,238,232,.45)';
    ctx.fillRect(0, y + 3, w, 2);
  }
  // 補修パッチ
  for (let i = 0; i < 4; i++) {
    const x = r() * w * 0.8, y = r() * h * 0.8, pw = 34 + r() * 52, ph = 26 + r() * 40;
    ctx.fillStyle = bump ? '#b4b4b4' : 'rgba(150,146,138,.55)';
    ctx.fillRect(x, y, pw, ph);
    ctx.strokeStyle = bump ? '#707070' : 'rgba(84,82,76,.8)';
    ctx.lineWidth = 2; ctx.strokeRect(x, y, pw, ph);
  }
  speckle(ctx, w, h, r, 2200,
    bump ? ['#7e7e7e', '#bcbcbc'] : ['#8f8b83', '#d2cec6', '#7c786f'], 1.7, 0.5);
}

function paintBark(ctx, w, h, bump) {
  // 樹皮: 縦の深い割れ目、隆起した稜、苔っぽい汚れ
  const r = rng(2121);
  ctx.fillStyle = bump ? '#8a8a8a' : '#7a6248';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) {
    const x = r() * w, ww = 4 + r() * 13;
    ctx.fillStyle = bump
      ? pick(r, ['#b8b8b8', '#a4a4a4', '#c6c6c6'])
      : pick(r, ['#8a7050', '#6e563c', '#96795a', '#5e4832']);
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(x, -6);
    for (let s = 0; s <= 8; s++) {
      ctx.lineTo(x + Math.sin(s * 1.7 + i) * 3 + ww * (0.4 + r() * 0.3), (s / 8) * (h + 12) - 6);
    }
    for (let s = 8; s >= 0; s--) {
      ctx.lineTo(x + Math.sin(s * 1.7 + i) * 3 - ww * 0.4, (s / 8) * (h + 12) - 6);
    }
    ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 60; i++) { // 割れ目
    const x = r() * w;
    ctx.strokeStyle = bump ? 'rgba(30,30,30,.85)' : 'rgba(44,32,20,.8)';
    ctx.lineWidth = 1 + r() * 2.6;
    ctx.beginPath();
    ctx.moveTo(x, r() * h * 0.4);
    ctx.quadraticCurveTo(x + (r() - 0.5) * 9, h * (0.4 + r() * 0.3),
      x + (r() - 0.5) * 12, h * (0.7 + r() * 0.4));
    ctx.stroke();
  }
  blotches(ctx, w, h, r, 14,
    bump ? ['#7c7c7c', '#9c9c9c'] : ['#5e6e46', '#8a7a52', '#4e3c2a'], 0.28);
  speckle(ctx, w, h, r, 1300,
    bump ? ['#666666', '#d0d0d0'] : ['#4e3a26', '#a8895e'], 1.8, 0.45);
}

function leafCluster(ctx, w, h, bump, seed, count, leafW, leafH, palette) {
  const r = rng(seed);
  ctx.fillStyle = bump ? '#7e7e7e' : palette[0];
  ctx.fillRect(0, 0, w, h);
  // 奥の影になる葉群
  blotches(ctx, w, h, r, 30,
    bump ? ['#5e5e5e', '#6e6e6e'] : [palette[1], palette[2]], 0.55);
  count = densityCount(count);
  for (let i = 0; i < count; i++) {
    const x = r() * w, y = r() * h;
    const a = r() * Math.PI * 2;
    const lw = leafW * (0.6 + r() * 0.9), lh = leafH * (0.6 + r() * 0.9);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a);
    ctx.globalAlpha = 0.72 + r() * 0.28;
    ctx.fillStyle = bump
      ? pick(r, ['#a8a8a8', '#c2c2c2', '#929292', '#d4d4d4'])
      : pick(r, palette.slice(2));
    ctx.beginPath();
    ctx.moveTo(-lw, 0);
    ctx.quadraticCurveTo(0, -lh, lw, 0);
    ctx.quadraticCurveTo(0, lh, -lw, 0);
    ctx.fill();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = bump ? '#e2e2e2' : palette[1];
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-lw, 0); ctx.lineTo(lw, 0); ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  // 手前の明るい葉先
  speckle(ctx, w, h, r, 500,
    bump ? ['#e8e8e8'] : [palette[palette.length - 1]], 2.2, 0.35);
}
function paintLeafCanopy(ctx, w, h, bump) {
  // 白寄りに作り、樹種の色 (インスタンス色) が上にかかる
  leafCluster(ctx, w, h, bump, 2222, 1500, 7, 3.2,
    ['#cfe0c4', '#7e9a72', '#a9c496', '#bcd2a6', '#94b482', '#e4f0d4']);
}
function paintHedgeLeaf(ctx, w, h, bump) {
  // 生垣: 小さく密な葉。刈り込まれた面の凹凸
  leafCluster(ctx, w, h, bump, 2323, 2400, 4.2, 2.1,
    ['#b9d2a8', '#5e7e52', '#8fb47c', '#a5c48e', '#74985f', '#d8eac4']);
}

// world: テクスチャ1枚の実寸 (m)。size: canvas解像度。
function paintHairStrands(ctx, w, h, bump) {
  const size = w;
  const rnd = rng(bump ? 2425 : 2424);
  ctx.fillStyle = bump ? '#b8b8b8' : '#e8e2da'; ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < densityCount(220); i++) {
    const x = rnd() * size;
    const tone = 168 + Math.floor(rnd() * 80);
    ctx.strokeStyle = 'rgb(' + tone + ',' + (tone - 8) + ',' + (tone - 18) + ')';
    ctx.lineWidth = 1 + rnd() * 2.4;
    ctx.beginPath();
    ctx.moveTo(x, -6);
    ctx.bezierCurveTo(x + (rnd() - 0.5) * 22, size * 0.35,
      x + (rnd() - 0.5) * 22, size * 0.7, x + (rnd() - 0.5) * 14, size + 6);
    ctx.stroke();
  }
  for (let i = 0; i < 46; i++) { // 艶の筋
    const x = rnd() * size;
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + 8, size / 2, x + 2, size); ctx.stroke();
  }
}

export const SURFACE_DEFS = {
  brick: { label: 'レンガ', world: [2.0, 1.0], size: 256, roughness: 0.95, bumpScale: 0.32, paint: paintBrick },
  wood: { label: '木造（板張り）', world: [1.44, 2.4], size: 256, roughness: 0.85, bumpScale: 0.24, paint: paintWoodBoards },
  plaster: { label: '漆喰', world: [2.0, 2.0], size: 256, roughness: 0.96, bumpScale: 0.19, paint: paintPlaster },
  stone: { label: '石積み', world: [2.4, 1.6], size: 256, roughness: 0.95, bumpScale: 0.35, paint: paintStone },
  tile: { label: '瓦', world: [2.4, 2.4], size: 256, roughness: 0.8, bumpScale: 0.39, paint: paintTile },
  shingle: { label: '板葺き', world: [2.4, 2.4], size: 256, roughness: 0.92, bumpScale: 0.32, paint: paintShingle },
  metal: { label: '金属屋根', world: [2.4, 3.0], size: 256, roughness: 0.5, metalness: 0.55, bumpScale: 0.21, paint: paintMetal },
  oak: { label: 'フローリング（明るい木）', world: [3.2, 3.2], size: 256, roughness: 0.55, bumpScale: 0.14, paint: floorPlanks(false) },
  walnut: { label: 'フローリング（濃い木）', world: [3.2, 3.2], size: 256, roughness: 0.5, bumpScale: 0.14, paint: floorPlanks(true) },
  parquet: { label: '寄木張り', world: [2.4, 2.4], size: 256, roughness: 0.55, bumpScale: 0.14, paint: paintParquet },
  stonefloor: { label: '石タイル', world: [3.2, 3.2], size: 256, roughness: 0.4, bumpScale: 0.12, paint: paintStoneFloor },
  cloth: { label: 'クロス', world: [1.2, 1.2], size: 192, roughness: 0.96, bumpScale: 0.10, paint: paintCloth },
  asphalt: { label: 'アスファルト', world: [6, 6], size: 256, roughness: 0.97, bumpScale: 0.28, paint: paintAsphalt },
  sidewalk: { label: '舗装板', world: [4, 2], size: 256, roughness: 0.94, bumpScale: 0.24, paint: paintSidewalk },
  plaza: { label: '石畳', world: [5, 5], size: 256, roughness: 0.9, bumpScale: 0.35, paint: paintPlaza },
  gravel: { label: '砂利・土', world: [4, 4], size: 256, roughness: 0.98, bumpScale: 0.35, paint: paintGravel },
  grass: { label: '芝', world: [4, 4], size: 256, roughness: 0.98, bumpScale: 0.21, paint: paintGrass },
  canvas: { label: '帆布', world: [2, 2], size: 192, roughness: 0.92, bumpScale: 0.12, paint: paintCanvas },
  rooftop: { label: '屋上防水面', world: [3, 3], size: 256, roughness: 0.94, bumpScale: 0.2, paint: paintRooftop },
  bark: { label: '樹皮', world: [0.9, 1.8], size: 256, roughness: 0.98, bumpScale: 0.42, paint: paintBark },
  leaf: { label: '葉の茂り', world: [1.6, 1.6], size: 256, roughness: 0.95, bumpScale: 0.3, paint: paintLeafCanopy },
  hedgeleaf: { label: '生垣の葉', world: [1.2, 0.8], size: 256, roughness: 0.96, bumpScale: 0.34, paint: paintHedgeLeaf },
  hair: { label: '髪の毛束', world: [0.7, 0.7], size: 192, roughness: 0.62, bumpScale: 0.16, paint: paintHairStrands },
};

const textureCache = new Map();
const materialCache = new Map();
export const SURFACE_IDS = Object.keys(SURFACE_DEFS);
export function surfaceCacheStats() {
  return { textures: textureCache.size, materials: materialCache.size,
           quality: surfaceQuality() };
}
function trimCache(cache, limit, dispose, isPinned) {
  while (cache.size > limit) {
    // 共有素材として固定されたものは、区画を離れて戻っても
    // 再生成・再ロードしないようキャッシュから外さない。
    const oldest = [...cache.keys()].find((key) =>
      !(isPinned && isPinned(cache.get(key))));
    if (oldest === undefined) break;
    const value = cache.get(oldest);
    cache.delete(oldest);
    // GPU側だけ解放する。canvas画像は残るため、使用中でも再転送で戻る。
    try { dispose(value); } catch { /* ignore */ }
  }
}

function surfaceTextures(THREE, id, pinned = false) {
  const existing = textureCache.get(id);
  if (existing) {
    if (pinned) existing.pinned = true;
    textureCache.delete(id);
    textureCache.set(id, existing); // LRU: 最近使ったものとして末尾へ
    return existing;
  }
  const def = SURFACE_DEFS[id] || SURFACE_DEFS.plaster;
  const size = Math.max(96, Math.round(def.size * SURFACE_QUALITY.sizeScale));
  const make = (bump) => {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    def.paint(c.getContext('2d'), size, size, bump);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = SURFACE_QUALITY.anisotropy;
    if (!bump) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const map = make(false);
  // スマホでは凹凸専用マップを作らず色マップを共有する (生成・転送が半分)。
  const bump = SURFACE_QUALITY.sharedBump ? map : make(true);
  const pair = { map, bump, pinned };
  textureCache.set(id, pair);
  trimCache(textureCache, SURFACE_QUALITY.cacheLimit, (pair2) => {
    if (pair2.map) pair2.map.dispose();
    if (pair2.bump && pair2.bump !== pair2.map) pair2.bump.dispose();
  }, (pair2) => pair2.pinned);
  return pair;
}

// opts: { color, repeat:[x,y], instanced, side, pinned }
// テクスチャは複製せず共有する。繰り返しはシェーダー側のUV変換で行うため、
// repeat が違っても同じGPUテクスチャを使い回せる (旧実装は repeat ごとに
// clone して同じ画像を何度もGPUへ転送していた)。
// instanced のときはインスタンス実寸からUVを決め、実寸を保つ。
// 返るマテリアルは共有物 (破棄しない)。
export function surfaceMaterial(THREE, id, opts) {
  const o = opts || {};
  const def = SURFACE_DEFS[id] || SURFACE_DEFS.plaster;
  const color = o.color || '#ffffff';
  const repeat = o.repeat || [1, 1];
  const key = [id, color, o.instanced ? 'i'
    : repeat.map((v) => v.toFixed(2)).join('x'), o.side || 0].join('|');
  const existing = materialCache.get(key);
  if (existing) {
    if (o.pinned) {
      existing.userData.pinned = true;
      surfaceTextures(THREE, id, true);
    }
    materialCache.delete(key);
    materialCache.set(key, existing);
    return existing;
  }
  const pair = surfaceTextures(THREE, id, !!o.pinned);
  const m = new THREE.MeshStandardMaterial({
    color,
    map: pair.map,
    bumpMap: pair.bump,
    bumpScale: def.bumpScale,
    roughnessMap: pair.bump,
    roughness: def.roughness,
    metalness: def.metalness || 0,
    side: o.side || THREE.FrontSide,
  });
  const world = def.world;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSurfaceWorld = { value: new THREE.Vector2(world[0], world[1]) };
    shader.uniforms.uSurfaceRepeat = { value: new THREE.Vector2(repeat[0], repeat[1]) };
    shader.vertexShader = 'uniform vec2 uSurfaceWorld;\nuniform vec2 uSurfaceRepeat;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vec2 surfaceUv = uv * uSurfaceRepeat;
        #ifdef USE_INSTANCING
          vec3 iScale = vec3(length(instanceMatrix[0].xyz),
            length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vec2 faceSize = abs(normal.x) > 0.5 ? iScale.zy
            : (abs(normal.y) > 0.5 ? iScale.xz : iScale.xy);
          surfaceUv = uv * faceSize / uSurfaceWorld;
        #endif
        #ifdef USE_MAP
          vMapUv = surfaceUv;
        #endif
        #ifdef USE_BUMPMAP
          vBumpMapUv = surfaceUv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = surfaceUv;
        #endif`);
  };
  m.customProgramCacheKey = () => 'surface-shared-v2';
  m.userData.shared = true;
  m.userData.pinned = !!o.pinned;
  materialCache.set(key, m);
  trimCache(materialCache, SURFACE_QUALITY.materialLimit,
    (mat) => mat.dispose(), (mat) => mat.userData && mat.userData.pinned);
  return m;
}
