import * as THREE from 'three';
import { CharacterParams } from '../types/character';

export interface FaceRenderState {
  blink: number; // 0 = open, 1 = closed
  mouthOpen: number; // 0 = default, 0..1 = talking open amount
}

/**
 * Draws the entire front face (skin shading, blush, crisp anime/game/chibi eyes,
 * eyelashes, double eyelids, eyebrows, subtle nose shadow, expressive mouth)
 * onto a 1024x1024 dynamic HTMLCanvasElement mapped cleanly to the sculpted head UVs.
 */
export function drawFaceCanvas(
  canvas: HTMLCanvasElement,
  params: CharacterParams,
  state: FaceRenderState = { blink: 0, mouthOpen: 0 }
): void {
  // [展示室ポート] この描画は目の大きさ等が 1024px 前提の絶対値で書かれている。
  // そのまま小さいキャンバスへ描くと顔の比率が崩れるため、座標系は
  // 1024 固定のまま、キャンバス実寸へ ctx.scale で縮小して描く。
  const W = 1024;
  const H = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.scale(canvas.width / 1024, canvas.height / 1024);

  const skinBase = new THREE.Color(params.skinColor);
  const skinShadow = skinBase.clone().lerp(new THREE.Color('#c97a68'), 0.24);
  const skinHighlight = skinBase.clone().lerp(new THREE.Color('#ffffff'), 0.18);

  // 1. Base skin fill with soft warm anime shading (fades to 100% pure skinBase at all canvas borders for ZERO cheek/neck seam!)
  ctx.fillStyle = `#${skinBase.getHexString()}`;
  ctx.fillRect(0, 0, W, H);

  const faceGrad = ctx.createRadialGradient(W * 0.5, H * 0.55, W * 0.06, W * 0.5, H * 0.55, W * 0.42);
  faceGrad.addColorStop(0, `rgba(${Math.round(skinHighlight.r * 255)}, ${Math.round(skinHighlight.g * 255)}, ${Math.round(skinHighlight.b * 255)}, 0.24)`);
  faceGrad.addColorStop(0.75, 'rgba(255, 255, 255, 0)');
  faceGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = faceGrad;
  ctx.fillRect(0, 0, W, H);

  // Soft translucent forehead bangs shadow (clipped cleanly inside central forehead so side edges remain seamless pure skin!)
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(W * 0.5, H * 0.38, W * 0.38, H * 0.18, 0, 0, Math.PI * 2);
  ctx.clip();
  const bangsShadow = ctx.createLinearGradient(0, H * 0.24, 0, H * 0.55);
  bangsShadow.addColorStop(0, `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.30)`);
  bangsShadow.addColorStop(0.65, `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.08)`);
  bangsShadow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = bangsShadow;
  ctx.fillRect(0, H * 0.24, W, H * 0.32);
  ctx.restore();

  const isChibi = params.bodyType === 'chibi';
  const isMale = params.gender === 'male';
  const cx = W * 0.5;

  // Classic Japanese Anime / VTuber facial golden ratio:
  // Classic Japanese anime / VTuber golden face ratio: eyes sit gracefully below head midpoint (~56% down from crown)
  // for a compact, expressive midface (ZERO high-eyes / long-lower-face uncanny look!)
  const eyeCenterY = H * (isChibi ? 0.618 : isMale ? 0.606 : 0.614) - params.eyeHeight * H * 0.1;
  const eyeSpreadX = W * (isChibi ? 0.185 : isMale ? 0.182 : 0.186) * params.eyeSpacing;
  const eyeScale = params.eyeSize * (isChibi ? (isMale ? 1.08 : 1.02) : isMale ? 0.94 : 1.04);

  // 2. Soft Watercolor Cheek Blush (high luminous anime blush across cheekbones!)
  const baseBlush = isMale ? params.blushIntensity * 0.35 : Math.max(isChibi ? 0 : 0.32, params.blushIntensity);
  const effectiveBlush = params.expression === 'shy' ? Math.max(0.85, baseBlush) : baseBlush;
  if (effectiveBlush > 0.01) {
    const blushY = eyeCenterY + H * (isChibi ? 0.095 : 0.076);
    for (const side of [-1, 1]) {
      const bx = cx + side * (eyeSpreadX + W * (isChibi ? 0.025 : 0.012));
      const rx = W * (params.expression === 'shy' ? 0.13 : isChibi ? 0.095 : 0.105);
      const ry = H * (params.expression === 'shy' ? 0.068 : isChibi ? 0.052 : 0.058);

      ctx.save();
      ctx.translate(bx, blushY);
      ctx.scale(1, ry / rx);
      const bGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, rx);
      bGrad.addColorStop(0, `rgba(255, 118, 134, ${(isChibi ? 0.62 : 0.46) * effectiveBlush})`);
      bGrad.addColorStop(0.55, `rgba(255, 136, 152, ${(isChibi ? 0.26 : 0.22) * effectiveBlush})`);
      bGrad.addColorStop(1, 'rgba(255, 145, 160, 0)');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Cute diagonal strokes on chibi or shy expression
      if ((isChibi || params.expression === 'shy') && effectiveBlush > 0.28) {
        ctx.save();
        ctx.strokeStyle = `rgba(245, 86, 118, ${0.28 * effectiveBlush})`;
        ctx.lineWidth = 3.0;
        ctx.lineCap = 'round';
        for (let k = -1; k <= 1; k++) {
          const sx = bx + k * 14;
          ctx.beginPath();
          ctx.moveTo(sx - 5, blushY + 8);
          ctx.lineTo(sx + 5, blushY - 8);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  // 3. Refined Japanese Anime Nose (soft warm bridge + petite tip highlight + delicate underside shadow!)
  const noseY = H * (isChibi ? 0.735 : isMale ? 0.730 : 0.736);
  const noseInk = skinBase.clone().lerp(new THREE.Color('#6b3f36'), 0.56);
  const noseShadowSoft = skinBase.clone().lerp(new THREE.Color('#b86d5c'), 0.36);

  if (isMale && !isChibi) {
    ctx.fillStyle = `rgba(${Math.round(noseShadowSoft.r * 255)}, ${Math.round(noseShadowSoft.g * 255)}, ${Math.round(noseShadowSoft.b * 255)}, 0.38)`;
    ctx.beginPath();
    ctx.moveTo(cx + 2, noseY - 30);
    ctx.lineTo(cx + 13, noseY + 4);
    ctx.lineTo(cx + 1, noseY + 9);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(${Math.round(noseInk.r * 255)}, ${Math.round(noseInk.g * 255)}, ${Math.round(noseInk.b * 255)}, 0.72)`;
    ctx.lineWidth = 3.0;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 3, noseY - 22);
    ctx.lineTo(cx + 5, noseY + 2);
    ctx.lineTo(cx - 2, noseY + 6);
    ctx.stroke();
  } else if (!isChibi) {
    // Semi-realistic anime / VTuber delicate nose: soft warm side shadow + petite tip highlight + soft base shadow!
    const nGrad = ctx.createRadialGradient(cx + 5, noseY - 4, 2, cx + 4, noseY - 4, 24);
    nGrad.addColorStop(0, `rgba(${Math.round(noseShadowSoft.r * 255)}, ${Math.round(noseShadowSoft.g * 255)}, ${Math.round(noseShadowSoft.b * 255)}, 0.42)`);
    nGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = nGrad;
    ctx.beginPath();
    ctx.ellipse(cx + 6, noseY - 6, 12, 24, 0.1, 0, Math.PI * 2);
    ctx.fill();

    // Soft underside nose shadow (defines petite nose tip cleanly!)
    ctx.fillStyle = `rgba(${Math.round(noseInk.r * 255)}, ${Math.round(noseInk.g * 255)}, ${Math.round(noseInk.b * 255)}, 0.44)`;
    ctx.beginPath();
    ctx.ellipse(cx, noseY + 5, 10, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle warm skin-matched nose-tip highlight (looks natural on ALL skin tones, never like a bright piercing dot!)
    ctx.fillStyle = `rgba(${Math.round(skinHighlight.r * 255)}, ${Math.round(skinHighlight.g * 255)}, ${Math.round(skinHighlight.b * 255)}, 0.42)`;
    ctx.beginPath();
    ctx.ellipse(cx - 1, noseY - 2, 5.5, 4.0, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Classic cute chibi nose
    ctx.fillStyle = `rgba(${Math.round(noseShadowSoft.r * 255)}, ${Math.round(noseShadowSoft.g * 255)}, ${Math.round(noseShadowSoft.b * 255)}, 0.44)`;
    ctx.beginPath();
    ctx.moveTo(cx + 2, noseY - 12);
    ctx.lineTo(cx + 10, noseY + 3);
    ctx.lineTo(cx + 1, noseY + 7);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `#${noseInk.getHexString()}`;
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 3, noseY - 5);
    ctx.lineTo(cx + 5, noseY + 2);
    ctx.lineTo(cx - 2, noseY + 4);
    ctx.stroke();
  }

  // 4. Eyes (Left & Right)
  const drawEye = (side: -1 | 1) => {
    // side = -1 is viewer's left (character's right eye), side = +1 is viewer's right (character's left eye)
    const ex = cx + side * eyeSpreadX;
    const ey = eyeCenterY;
    const irisHex =
      side > 0
        ? params.eyeColorLeft
        : params.heterochromia
          ? params.eyeColorRight
          : params.eyeColorLeft;

    const eyeW = params.eyeWidth ?? 1.0;
    const eyeH = params.eyeAspect ?? 1.0;
    const ew = 76 * eyeScale * (isChibi ? 1.04 : 1.15) * eyeW;
    const eh =
      (isChibi ? 86 : 66) *
      eyeScale *
      (isChibi ? (isMale ? 1.02 : 1.06) : isMale ? 0.82 : 0.92) *
      eyeH *
      (params.expression === 'cool' || params.expression === 'shy'
        ? 0.86
        : params.expression === 'angry'
          ? 0.88
          : params.expression === 'surprised'
            ? 1.12
            : 1.0);

    ctx.save();
    ctx.translate(ex, ey);
    // Natural gentle tilt (no overly harsh slant on male!)
    const genderTilt = isMale ? 0.03 : -0.01;
    ctx.rotate(-side * (params.eyeTilt + genderTilt) * 0.55);

    const openFactor = Math.max(0, 1 - state.blink);
    const isHappyClosed = params.expression === 'happy' && state.blink < 0.2;

    if (openFactor < 0.14 || isHappyClosed) {
      // Closed happy / blinking curved eye arc
      ctx.strokeStyle = '#1b1826';
      ctx.lineWidth = 9 * eyeScale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (isHappyClosed) {
        // Cheerful upward arc (^ ^)
        ctx.moveTo(-ew * 0.85, eh * 0.12);
        ctx.quadraticCurveTo(0, -eh * 0.52, ew * 0.85, eh * 0.12);
      } else {
        // Gentle downward blink arc
        ctx.moveTo(-ew * 0.85, -eh * 0.05);
        ctx.quadraticCurveTo(0, eh * 0.34, ew * 0.85, -eh * 0.05);
      }
      ctx.stroke();

      // Tiny wing lash
      ctx.lineWidth = 5.5 * eyeScale;
      ctx.beginPath();
      ctx.moveTo(side * ew * 0.76, isHappyClosed ? eh * 0.04 : -eh * 0.02);
      ctx.lineTo(side * ew * 1.04, isHappyClosed ? -eh * 0.12 : -eh * 0.16);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const curH = eh * openFactor;

    // Eye opening clip path (wide-open bright round chibi eyes / graceful almond standard-tall eyes!)
    const upperArch = isChibi ? 1.12 : 0.98;
    const lowerArch = isChibi ? 0.98 : 0.92;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-ew * 0.92, curH * 0.06);
    ctx.bezierCurveTo(-ew * 0.55, -curH * upperArch, ew * 0.55, -curH * upperArch, ew * 0.94, curH * 0.04);
    ctx.bezierCurveTo(ew * 0.55, curH * lowerArch, -ew * 0.55, curH * lowerArch, -ew * 0.92, curH * 0.06);
    ctx.closePath();
    ctx.clip();

    // Sclera fill
    ctx.fillStyle = '#fdfeff';
    ctx.fillRect(-ew, -eh, ew * 2, eh * 2);

    // Subtle upper sclera shadow
    const scGrad = ctx.createLinearGradient(0, -curH, 0, curH * 0.15);
    scGrad.addColorStop(0, 'rgba(92, 108, 150, 0.45)');
    scGrad.addColorStop(0.55, 'rgba(130, 145, 180, 0.12)');
    scGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = scGrad;
    ctx.fillRect(-ew, -eh, ew * 2, eh * 1.3);

    // Iris
    const baseCol = new THREE.Color(irisHex);
    const darkCol = baseCol.clone().multiplyScalar(0.32);
    const brightCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.58);

    // Iris (naturally circular/proportional even when eyeAspect is slim for realistic/mature eyes!)
    const irisFit = Math.min(1.06, 0.72 + eyeH * 0.28);
    const irX = (isMale && !isChibi ? 45 : 52) * eyeScale * params.irisSize * irisFit * (0.85 + eyeW * 0.15);
    const irY = (isMale && !isChibi ? 49 : 58) * eyeScale * params.irisSize * irisFit;
    const irCenterY = eh * 0.05;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, irCenterY, irX, irY, 0, 0, Math.PI * 2);
    ctx.clip();

    const irisGrad = ctx.createLinearGradient(0, irCenterY - irY, 0, irCenterY + irY);
    irisGrad.addColorStop(0, `#${darkCol.getHexString()}`);
    irisGrad.addColorStop(0.36, `#${baseCol.getHexString()}`);
    irisGrad.addColorStop(0.8, `#${brightCol.getHexString()}`);
    irisGrad.addColorStop(1, `#${baseCol.getHexString()}`);
    ctx.fillStyle = irisGrad;
    ctx.fillRect(-irX, irCenterY - irY, irX * 2, irY * 2);

    // Subtle radial iris sheen lines
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * irX * 0.3, irCenterY + Math.sin(a) * irY * 0.3);
      ctx.lineTo(Math.cos(a) * irX * 0.92, irCenterY + Math.sin(a) * irY * 0.92);
      ctx.stroke();
    }

    // Lower luminous crescent inside iris
    const glowGrad = ctx.createRadialGradient(0, irCenterY + irY * 0.45, 3, 0, irCenterY + irY * 0.45, irX * 0.78);
    glowGrad.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
    glowGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.24)');
    glowGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(-irX, irCenterY - irY, irX * 2, irY * 2);

    // Pupil
    ctx.fillStyle = `#${darkCol.clone().multiplyScalar(0.55).getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(0, irCenterY - 1, irX * 0.36, irY * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();

    // Top eyelid shadow over iris
    const topIrisDark = ctx.createLinearGradient(0, irCenterY - irY, 0, irCenterY + irY * 0.15);
    topIrisDark.addColorStop(0, 'rgba(15, 16, 32, 0.65)');
    topIrisDark.addColorStop(0.55, 'rgba(15, 16, 32, 0.14)');
    topIrisDark.addColorStop(1, 'rgba(15, 16, 32, 0)');
    ctx.fillStyle = topIrisDark;
    ctx.fillRect(-irX, irCenterY - irY, irX * 2, irY * 1.3);

    ctx.restore();

    // Limbal ring
    ctx.strokeStyle = `#${darkCol.clone().multiplyScalar(0.75).getHexString()}`;
    ctx.lineWidth = 4.2 * eyeScale;
    ctx.beginPath();
    ctx.ellipse(0, irCenterY, irX, irY, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp catchlights (same lighting direction on both eyes!)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.beginPath();
    ctx.ellipse(-irX * 0.38, irCenterY - irY * 0.34, irX * 0.25, irY * 0.21, -0.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.beginPath();
    ctx.arc(irX * 0.35, irCenterY + irY * 0.34, irX * 0.12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.arc(irX * 0.22, irCenterY - irY * 0.48, irX * 0.065, 0, Math.PI * 2);
    ctx.fill();

    // Teardrop shimmer for 'sad' expression (うるうる瞳!)
    if (params.expression === 'sad') {
      ctx.fillStyle = 'rgba(225, 244, 255, 0.88)';
      ctx.beginPath();
      ctx.ellipse(-ew * 0.28, curH * 0.62, 13, 8, 0.2, 0, Math.PI * 2);
      ctx.ellipse(ew * 0.28, curH * 0.62, 11, 7, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore(); // end eye clip

    // Soft warm rose-brown eyeshadow & cute tear-bag (涙袋) on 5.5/7頭身 female!
    if (!isChibi && !isMale) {
      const esGrad = ctx.createRadialGradient(side * ew * 0.14, -curH * 0.25, ew * 0.25, side * ew * 0.16, -curH * 0.1, ew * 1.38);
      esGrad.addColorStop(0, 'rgba(205, 118, 112, 0.34)');
      esGrad.addColorStop(0.65, 'rgba(218, 138, 132, 0.14)');
      esGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = esGrad;
      ctx.beginPath();
      ctx.ellipse(side * ew * 0.12, -curH * 0.15, ew * 1.35, curH * 1.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Thick stylized upper eyelash + feathered anime lashes (rich dark brown-black for semi-real beauty!)
    ctx.strokeStyle = !isChibi && !isMale ? '#2a1a1d' : '#1b1620';
    ctx.lineWidth = (isMale ? 8.5 : isChibi ? 14 : 11.5) * eyeScale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (isMale && !isChibi) {
      ctx.moveTo(-ew * 0.94, -curH * 0.06);
      ctx.quadraticCurveTo(0, -curH * 1.05, ew * 0.96, -curH * 0.14);
    } else {
      ctx.moveTo(-ew * 0.96, curH * 0.06);
      ctx.bezierCurveTo(-ew * 0.55, -curH * 1.04, ew * 0.55, -curH * 1.04, ew * 0.98, curH * 0.04);
    }
    ctx.stroke();

    // Outer lash wing + delicate fanned anime lashes on female!
    if (!isMale) {
      ctx.lineWidth = (isChibi ? 6.8 : 5.4) * eyeScale;
      ctx.beginPath();
      ctx.moveTo(side * ew * 0.84, -curH * 0.10);
      ctx.quadraticCurveTo(side * ew * 1.06, -curH * 0.22, side * ew * 1.22, -curH * 0.38);
      ctx.stroke();

      if (!isChibi) {
        // Fine feathered upper & lower outer lashes matching the 5.5/7頭身 reference!
        ctx.lineWidth = 3.2 * eyeScale;
        for (let l = 0; l < 4; l++) {
          const lt = 0.25 + l * 0.22;
          const lx = side * ew * lt;
          const ly = -curH * (0.86 - Math.pow(lt, 2) * 0.65);
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + side * (8 + l * 5), ly - (14 - l * 2));
          ctx.stroke();
        }
        // Subtle outer lower lashes
        ctx.strokeStyle = 'rgba(62, 38, 42, 0.55)';
        ctx.lineWidth = 2.2 * eyeScale;
        for (let l = 0; l < 3; l++) {
          const lx = side * ew * (0.42 + l * 0.18);
          const ly = curH * (0.84 - l * 0.12);
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + side * 6, ly + 8);
          ctx.stroke();
        }
      }
    }

    // Delicate lower eyelash accent
    ctx.strokeStyle = !isChibi && !isMale ? 'rgba(92, 54, 58, 0.45)' : 'rgba(35, 30, 48, 0.55)';
    ctx.lineWidth = (isChibi ? 3.2 : 2.6) * eyeScale;
    ctx.beginPath();
    ctx.moveTo(-ew * 0.58, curH * 0.80);
    ctx.quadraticCurveTo(0, curH * 0.94, ew * 0.58, curH * 0.80);
    ctx.stroke();

    // Soft cute tear-bag (涙袋) highlight & warm shadow beneath lower lid on 5.5/7頭身 female!
    if (!isChibi && !isMale) {
      ctx.fillStyle = 'rgba(255, 245, 240, 0.52)';
      ctx.beginPath();
      ctx.ellipse(0, curH * 1.06, ew * 0.58, curH * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.42)`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-ew * 0.52, curH * 1.18);
      ctx.quadraticCurveTo(0, curH * 1.32, ew * 0.52, curH * 1.18);
      ctx.stroke();
    }

    // Crisp double-eyelid crease (二重ライン)
    ctx.strokeStyle = `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.78)`;
    ctx.lineWidth = isChibi ? 2.8 : 3.2;
    ctx.beginPath();
    ctx.moveTo(-ew * 0.72, -curH * 0.94 - 11);
    ctx.quadraticCurveTo(0, -curH * 1.32 - 14, ew * 0.72, -curH * 0.94 - 11);
    ctx.stroke();

    ctx.restore();
  };

  drawEye(-1);
  drawEye(1);

  // 5. Eyebrows (眉毛)
  const browColor = new THREE.Color(params.hairColor).multiplyScalar(0.62);
  const browExprOffset =
    params.expression === 'surprised'
      ? -18
      : params.expression === 'cool' || params.expression === 'angry'
        ? 14
        : 0;
  const browExprTilt =
    params.expression === 'angry'
      ? -0.34
      : params.expression === 'sad' || params.expression === 'shy'
        ? 0.28
        : params.expression === 'cool'
          ? -0.14
          : 0;

  const browEyeH = params.eyeAspect ?? 1.0;
  for (const side of [-1, 1]) {
    const bx = cx + side * eyeSpreadX;
    const by =
      eyeCenterY -
      (isMale ? 68 : isChibi ? 80 : 72) * eyeScale * (0.58 + browEyeH * 0.34) -
      params.eyebrowHeight * H * 0.08 +
      browExprOffset;
    const bw = (isMale ? 58 : 52) * (0.85 + eyeScale * 0.15) * (0.75 + (params.eyeWidth ?? 1.0) * 0.25);

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(-side * (params.eyebrowTilt + browExprTilt + (isMale ? -0.02 : 0.02)) * 0.65);
    ctx.strokeStyle = `#${browColor.getHexString()}`;
    ctx.lineWidth = (isMale ? 9.5 : 6.6) * params.eyebrowThickness;
    ctx.lineCap = 'round';
    ctx.beginPath();
    // Use cute delicate chibi nose for ALL chibi characters (including Eva!); refined bridge for standard/tall male!
  if (isMale && !isChibi) {
      // Clean, handsome shonen/VTuber male eyebrow (natural gentle arch!)
      ctx.moveTo(-bw, 4);
      ctx.quadraticCurveTo(0, -6, bw, 3);
    } else {
      ctx.moveTo(-bw, 6);
      ctx.quadraticCurveTo(0, -10, bw, 5);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 6. Mouth / Lips (skin-adaptive contrast so mouth is crisp & clearly readable on ALL skin tones, fair to dark!)
  const mouthY = H * (isChibi ? 0.828 : isMale ? 0.838 : 0.844);
  const smile = params.mouthSmile;
  const adaptiveLipInk = skinBase.clone().multiplyScalar(0.42).lerp(new THREE.Color('#3b1414'), 0.35);
  const lipLineCol = `#${adaptiveLipInk.getHexString()}`;
  const mouthFillCol = '#d64c68';
  const tongueCol = '#f48ea2';
  const openAmt = Math.max(
    state.mouthOpen,
    params.expression === 'happy' ? 0.65 : params.expression === 'surprised' ? 0.55 : 0
  );

  ctx.save();
  ctx.translate(cx, mouthY);

  if (params.expression === 'sad' && state.mouthOpen < 0.2) {
    // Soft sad frown
    ctx.strokeStyle = lipLineCol;
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-24, 8);
    ctx.quadraticCurveTo(0, -10, 24, 8);
    ctx.stroke();
  } else if ((params.expression === 'angry' || params.expression === 'shy') && state.mouthOpen < 0.2) {
    // Cute pouting anime mouth (ぷんすか / 照れむーっ)
    ctx.strokeStyle = lipLineCol;
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-18, 6);
    ctx.quadraticCurveTo(0, -8, 18, 6);
    ctx.stroke();
  } else if (params.expression === 'surprised' && state.mouthOpen < 0.2) {
    // Cute surprised O mouth
    ctx.fillStyle = mouthFillCol;
    ctx.beginPath();
    ctx.ellipse(0, 4, 18, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = lipLineCol;
    ctx.lineWidth = 4;
    ctx.stroke();
  } else if (openAmt > 0.14) {
    // Open expressive anime / VTuber talking or laughing mouth (re-trace path before stroke since ctx.restore doesn't restore path!)
    const mw = (38 + Math.max(0, smile) * 16) * (isChibi ? 0.94 : 1.0);
    const mh = 14 + openAmt * 38;
    const traceOpenMouth = () => {
      ctx.beginPath();
      ctx.moveTo(-mw, -4);
      ctx.quadraticCurveTo(0, -4 - smile * 6, mw, -4);
      ctx.quadraticCurveTo(mw * 0.72, mh, 0, mh + 4);
      ctx.quadraticCurveTo(-mw * 0.72, mh, -mw, -4);
      ctx.closePath();
    };

    ctx.save();
    traceOpenMouth();
    ctx.clip();
    ctx.fillStyle = mouthFillCol;
    ctx.fillRect(-mw - 4, -20, mw * 2 + 8, mh + 40);

    // Soft tongue highlight cleanly clipped inside bottom of mouth
    ctx.fillStyle = tongueCol;
    ctx.beginPath();
    ctx.ellipse(0, mh * 0.82, mw * 0.62, mh * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle upper teeth gleam
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fillRect(-mw * 0.80, -10, mw * 1.60, 12);
    ctx.restore();

    traceOpenMouth();
    ctx.strokeStyle = lipLineCol;
    ctx.lineWidth = 4.2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  } else {
    // Stylized sculpted anime lips (soft rosy coral tint + plump lower-lip gloss + subtle chin-top shadow on 5.5/7頭身!)
    const mw = (isMale ? 34 : isChibi ? 28 : 34) + Math.max(0, smile) * 10;
    const cornerY = -smile * (isChibi ? 15 : 9);
    const midY = smile * 3;
    const baseLip = params.lipIntensity ?? (isMale ? 0.1 : 0.45);
    const lipAmt = !isChibi && !isMale ? Math.max(0.55, baseLip) : baseLip;
    const lipCol = new THREE.Color(params.lipColor || '#e87a90');
    const lipRgb = `${Math.round(lipCol.r * 255)}, ${Math.round(lipCol.g * 255)}, ${Math.round(lipCol.b * 255)}`;

    if (lipAmt > 0.05) {
      ctx.save();
      ctx.fillStyle = `rgba(${lipRgb}, ${0.58 * lipAmt})`;
      // Delicate cupid's bow upper lip
      ctx.beginPath();
      ctx.moveTo(-mw * 0.92, cornerY);
      ctx.quadraticCurveTo(-mw * 0.36, midY - 12 * lipAmt, 0, midY - 6 * lipAmt);
      ctx.quadraticCurveTo(mw * 0.36, midY - 12 * lipAmt, mw * 0.92, cornerY);
      ctx.quadraticCurveTo(0, midY + 2, -mw * 0.92, cornerY);
      ctx.closePath();
      ctx.fill();

      // Soft plump lower lip
      ctx.fillStyle = `rgba(${lipRgb}, ${0.68 * lipAmt})`;
      ctx.beginPath();
      ctx.moveTo(-mw * 0.86, cornerY + 1);
      ctx.quadraticCurveTo(0, midY + 2, mw * 0.86, cornerY + 1);
      ctx.quadraticCurveTo(mw * 0.46, midY + 21 * (0.45 + lipAmt * 0.55), 0, midY + 22 * (0.45 + lipAmt * 0.55));
      ctx.quadraticCurveTo(-mw * 0.46, midY + 21 * (0.45 + lipAmt * 0.55), -mw * 0.86, cornerY + 1);
      ctx.closePath();
      ctx.fill();

      // Glossy highlight sparkle on lower lip
      if (lipAmt > 0.28) {
        ctx.fillStyle = `rgba(255, 255, 255, ${0.55 * lipAmt})`;
        ctx.beginPath();
        ctx.ellipse(-mw * 0.14, midY + 11 * lipAmt, mw * 0.24, 3.8 * lipAmt, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Subtle warm shadow directly under lower lip defining the cute anime chin!
    if (!isChibi) {
      const chinSh = ctx.createRadialGradient(0, midY + 26, 2, 0, midY + 26, mw * 0.55);
      chinSh.addColorStop(0, `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.42)`);
      chinSh.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = chinSh;
      ctx.beginPath();
      ctx.ellipse(0, midY + 26, mw * 0.52, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = isMale
      ? lipLineCol
      : lipAmt > 0.4
        ? `#${lipCol.clone().multiplyScalar(0.50).getHexString()}`
        : lipLineCol;
    ctx.lineWidth = isMale ? 5.6 : isChibi ? 4.4 : 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-mw, cornerY);
    ctx.quadraticCurveTo(-mw * 0.35, midY + (isChibi ? 0 : 1.5), 0, midY + (isChibi ? 0 : -1.5));
    ctx.quadraticCurveTo(mw * 0.35, midY + (isChibi ? 0 : 1.5), mw, cornerY);
    ctx.stroke();
  }

  ctx.restore();

  // 7. Facial Hair / Beard (ヒゲ各種 — full jawline wrapping + independent facialHairColor!)
  if (params.facialHair && params.facialHair !== 'none') {
    const fhCol = new THREE.Color(params.facialHairColor || params.hairColor);
    const fhDark = fhCol.clone().multiplyScalar(0.72);
    const fhLight = fhCol.clone().lerp(new THREE.Color('#ffffff'), 0.16);
    const fhHex = `#${fhCol.getHexString()}`;
    const fhRgb = `${Math.round(fhCol.r * 255)}, ${Math.round(fhCol.g * 255)}, ${Math.round(fhCol.b * 255)}`;

    ctx.save();
    if (params.facialHair === 'stubble') {
      // Natural rugged 5-o'clock shadow wrapping smoothly across the ENTIRE jawline, sideburns, chin & upper lip!
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - 420, eyeCenterY + 65);
      ctx.quadraticCurveTo(cx - 290, mouthY - 12, cx - 105, mouthY - 22);
      ctx.quadraticCurveTo(cx, mouthY - 30, cx + 105, mouthY - 22);
      ctx.quadraticCurveTo(cx + 290, mouthY - 12, cx + 420, eyeCenterY + 65);
      ctx.lineTo(cx + 460, H);
      ctx.lineTo(cx - 460, H);
      ctx.closePath();
      ctx.clip();

      const stGrad = ctx.createRadialGradient(cx, mouthY + 80, 40, cx, mouthY + 40, 440);
      stGrad.addColorStop(0, `rgba(${fhRgb}, 0.34)`);
      stGrad.addColorStop(0.72, `rgba(${fhRgb}, 0.24)`);
      stGrad.addColorStop(1, `rgba(${fhRgb}, 0.08)`);
      ctx.fillStyle = stGrad;
      ctx.fillRect(0, eyeCenterY + 40, W, H - eyeCenterY);

      // Fine natural stubble stippling across jaw & chin
      ctx.fillStyle = `rgba(${fhRgb}, 0.44)`;
      for (let i = 0; i < 320; i++) {
        const a = (i * 2.39996) % (Math.PI * 2);
        const r = Math.sqrt(i / 320);
        const px = cx + Math.cos(a) * r * 380;
        const py = mouthY + 55 + Math.sin(a) * r * 165;
        if (Math.abs(px - cx) < 52 && Math.abs(py - mouthY) < 22) continue;
        ctx.fillRect(px, py, 3, 3.5);
      }
      ctx.restore();
    }

    if (params.facialHair === 'goatee') {
      // Clean chin goatee hugging tightly from beneath lower lip all the way down to the chin edge!
      ctx.fillStyle = fhHex;
      ctx.beginPath();
      ctx.moveTo(cx - 58, mouthY + 26);
      ctx.quadraticCurveTo(cx, mouthY + 18, cx + 58, mouthY + 26);
      ctx.quadraticCurveTo(cx + 76, mouthY + 115, cx + 45, H);
      ctx.lineTo(cx - 45, H);
      ctx.quadraticCurveTo(cx - 76, mouthY + 115, cx - 58, mouthY + 26);
      ctx.closePath();
      ctx.fill();

      // Subtle hair stroke texture along goatee
      ctx.strokeStyle = `#${fhDark.getHexString()}`;
      ctx.lineWidth = 2.6;
      for (let k = -5; k <= 5; k++) {
        ctx.beginPath();
        ctx.moveTo(cx + k * 9, mouthY + 26);
        ctx.lineTo(cx + k * 10, H);
        ctx.stroke();
      }
    }

    if (params.facialHair === 'fullBeard' || params.facialHair === 'sageBeard') {
      // Full anatomical jawline beard wrapping from BOTH sideburns cleanly along cheeks, jaw & entire chin!
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - 460, eyeCenterY + 35);
      ctx.lineTo(cx - 405, eyeCenterY + 55);
      ctx.quadraticCurveTo(cx - 305, mouthY - 8, cx - 125, mouthY + 16);
      ctx.quadraticCurveTo(cx - 62, mouthY + 28, cx, mouthY + 24);
      ctx.quadraticCurveTo(cx + 62, mouthY + 28, cx + 125, mouthY + 16);
      ctx.quadraticCurveTo(cx + 305, mouthY - 8, cx + 405, eyeCenterY + 55);
      ctx.lineTo(cx + 460, eyeCenterY + 35);
      ctx.lineTo(cx + 490, H);
      ctx.lineTo(cx - 490, H);
      ctx.closePath();

      const bGrad = ctx.createLinearGradient(0, eyeCenterY + 40, 0, H);
      bGrad.addColorStop(0, `rgba(${fhRgb}, 0.88)`);
      bGrad.addColorStop(0.35, fhHex);
      bGrad.addColorStop(1, `#${fhDark.getHexString()}`);
      ctx.fillStyle = bGrad;
      ctx.fill();

      // Layered natural beard grain strokes following the jawline direction
      ctx.clip();
      for (let x = 40; x < W - 40; x += 14) {
        const dx = (x - cx) / 450;
        ctx.strokeStyle = x % 28 === 0 ? `#${fhDark.getHexString()}` : `#${fhLight.getHexString()}`;
        ctx.globalAlpha = x % 28 === 0 ? 0.42 : 0.20;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(x, eyeCenterY + 40);
        ctx.quadraticCurveTo(x - dx * 28, mouthY + 70, x - dx * 50, H + 10);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    if (
      params.facialHair === 'mustache' ||
      params.facialHair === 'goatee' ||
      params.facialHair === 'fullBeard' ||
      params.facialHair === 'sageBeard'
    ) {
      // Styled mustache neatly framing upper lip (connects cleanly into fullBeard cheeks!)
      ctx.fillStyle = fhHex;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx, mouthY - 22);
        ctx.bezierCurveTo(
          cx + side * 38,
          mouthY - 29,
          cx + side * 82,
          mouthY - 12,
          cx + side * (params.facialHair === 'fullBeard' || params.facialHair === 'sageBeard' ? 115 : params.facialHair === 'mustache' ? 92 : 72),
          mouthY + (params.facialHair === 'fullBeard' || params.facialHair === 'sageBeard' ? 28 : params.facialHair === 'mustache' ? 4 : 16)
        );
        ctx.quadraticCurveTo(cx + side * 42, mouthY - 4, cx, mouthY - 7);
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.restore();
  }
  ctx.restore(); // [展示室ポート] drawFaceCanvas 冒頭の save/scale を戻す
}
