// QR 코드를 앱 안에서 SVG 문자열로 만든다 (외부 서비스 호출 없음)
// 2026-11-29: 확인서 QR을 api.qrserver.com으로 만들던 것을 바꿈. 그 방식은 기록 ID·시각·해시·GPS 위치가
// QR 내용으로 외부 서비스에 전송됐다.
// qrcode 패키지의 핵심 인코더(lib/core/qrcode)만 쓴다. 이 모듈은 canvas·fs에 의존하지 않아 웹·네이티브 모두 된다.
// @ts-expect-error 타입 선언이 없는 내부 경로
import QRCodeCore from 'qrcode/lib/core/qrcode.js';

type BitMatrix = { size: number; get(row: number, col: number): number | boolean };

export function qrSvg(text: string, opts: { size?: number; margin?: number } = {}): string {
  const { modules } = QRCodeCore.create(text, { errorCorrectionLevel: 'M' }) as { modules: BitMatrix };
  const margin = opts.margin ?? 2;
  const n = modules.size + margin * 2;
  const size = opts.size ?? 160;
  let d = '';
  for (let r = 0; r < modules.size; r++) {
    for (let c = 0; c < modules.size; c++) {
      if (modules.get(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR코드">`
    + `<rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
