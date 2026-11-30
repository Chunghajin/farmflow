import { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  ActivityIndicator, Platform, ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { computeTxHash, fetchRecord, stampTxHash, updateRecordLocation, type DbRecord } from '../lib/db';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { PdfViewer } from '../components/common/PdfViewer';
import { qrSvg } from '../lib/qr-svg';
import { signImageRef, SIGNED_URL_TTL_PRINT } from '../lib/storage-image';
import { useAuth } from '../lib/auth';
import { DEMO_NO_LOCATION } from '../lib/demo-account';

// 기록 확인 코드(tx_hash)가 실제로 확인하는 것 (Codex 검수 #4, 2026-11-29)
//   SHA-256(기록 ID | 저장 시각 | 사진 주소). 사진 주소는 records.image_url에 저장된 문자열 그대로다
//   (2026-11-29 이후 기록은 저장소 경로, 그 전 기록은 공개 URL). 앱이 저장 직후 계산해 records.tx_hash에 넣는다.
//   이 화면은 같은 방식으로 다시 계산해 저장된 값과 같은지만 보여 준다.
//   사진 파일 내용, 기록 종류·메모·양식 내용은 계산에 들어가지 않고, 블록체인·외부 기관 인증도 아니다.
//   그래서 "위변조되지 않았다"고 말하지 않는다.
const HASH_SCOPE = '기록 ID·저장 시각·사진 주소';
const HASH_LIMITS = '사진 파일 내용과 기록 종류·메모·양식 내용은 계산에 들어가지 않으므로, 이 값만으로 기록 전체가 바뀌지 않았다고 보증할 수는 없습니다. 외부 기관 인증이나 블록체인 기록이 아닙니다.';

// ─── HTML 생성 ─────────────────────────────────────────────────────────────

// QR은 앱 안에서 SVG로 만든다(src/lib/qr-svg.ts). 예전에는 api.qrserver.com에 QR 내용(기록 ID·시각·해시·위치)을 보냈다

// photoUrl: 문서를 열기 직전에 받은 서명 URL(1시간). 사진 주소는 QR·본문 글자에는 넣지 않는다
function buildCertHtml(record: DbRecord, hashMatch: boolean | null, photoUrl: string | null, isDemo = false): string {
  const issueDate = new Date().toLocaleString('ko-KR', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const recDate = new Date(record.created_at).toLocaleString('ko-KR', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const shortId = record.id.slice(0, 8).toUpperCase();
  const hashDisplay = record.tx_hash
    ? `${record.tx_hash.slice(0, 16)} ${record.tx_hash.slice(16, 32)}\n${record.tx_hash.slice(32, 48)} ${record.tx_hash.slice(48)}`
    : '(해시 생성 중)';

  // 공개 데모 계정은 위치를 저장하지 않는다(2026-11-30). 예전 데모 기록에 좌표가 남아 있어도 보여 주지 않는다
  const locationStr = isDemo
    ? DEMO_NO_LOCATION
    : (record.lat && record.lon)
      ? `${record.lat.toFixed(6)}°N, ${record.lon.toFixed(6)}°E`
      : '위치 정보 없음';

  const qrData = [
    `[팜플 방역기록 확인]`,
    `ID: ${record.id}`,
    `유형: ${record.type}`,
    `시각: ${record.created_at}`,
    `SHA-256: ${record.tx_hash ?? 'pending'}`,
    `위치: ${locationStr}`,
  ].join('\n');

  const css = `
* { box-sizing:border-box; margin:0; padding:0; }
body { font-family:'Apple SD Gothic Neo','맑은 고딕',sans-serif; font-size:12px;
  background:#f0f4f8; color:#111; word-break:keep-all; }
@media print {
  body { background:#fff; word-break:normal; }
  .no-print { display:none !important; }
  .cert { box-shadow:none !important; margin:0 !important; }
}
.print-bar { position:sticky; top:0; background:#0a2e16; color:#fff; padding:10px 16px;
  display:flex; gap:14px; align-items:center; z-index:100; flex-wrap:wrap; }
.print-btn { background:#fff; color:#0a2e16; border:none; border-radius:6px;
  padding:7px 18px; font-size:13px; font-weight:700; cursor:pointer; flex-shrink:0; }
.cert { max-width:700px; margin:16px auto; background:#fff;
  border-radius:12px; overflow:hidden;
  box-shadow:0 4px 24px rgba(0,0,0,.12); }

/* 헤더 */
.cert-header { background:linear-gradient(135deg,#0a2e16 0%,#1a5c30 100%);
  padding:20px 20px; display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px; }
.cert-title-ko { font-size:18px; font-weight:900; color:#fff; letter-spacing:-0.5px; white-space:nowrap; }
.cert-title-en { font-size:10px; color:rgba(255,255,255,.65); margin-top:4px; letter-spacing:0.3px; word-break:break-all; }
.cert-no { text-align:right; flex-shrink:0; }
.cert-no-label { font-size:9px; color:rgba(255,255,255,.5); }
.cert-no-val { font-size:14px; font-weight:800; color:#4ade80; margin-top:2px; }

/* 바디 */
.body { padding:20px 16px; display:flex; gap:20px; flex-wrap:wrap; }
.left { flex:1; min-width:200px; }
.right { width:170px; flex-shrink:0; }

/* 섹션 */
.section { margin-bottom:20px; }
.section-title { font-size:10px; font-weight:800; letter-spacing:1px; text-transform:uppercase;
  color:#0a2e16; border-bottom:2px solid #0a2e16; padding-bottom:5px; margin-bottom:10px; }
.kv-grid { display:grid; grid-template-columns:auto 1fr; gap:5px 12px; align-items:start; }
.kv-key { font-size:11px; font-weight:700; color:#555; white-space:nowrap; }
.kv-val { font-size:11px; color:#111; word-break:break-all; }
.hash-box { background:#f5f5f5; border-radius:6px; padding:10px 12px;
  font-family:'Courier New',monospace; font-size:10px; color:#1a1a1a;
  line-height:1.8; word-break:break-all; white-space:pre-wrap; border-left:3px solid #0a2e16; }

/* 사진 */
.photo-box { width:100%; aspect-ratio:4/3; border-radius:8px; overflow:hidden;
  background:#e8e8e8; margin-bottom:12px; }
.photo-box img { width:100%; height:100%; object-fit:cover; }
.photo-none { width:100%; aspect-ratio:4/3; border-radius:8px;
  background:#f0f0f0; display:flex; flex-direction:column;
  align-items:center; justify-content:center; gap:6px;
  font-size:10px; color:#aaa; margin-bottom:12px; }

/* QR */
.qr-wrap { border:2px solid #0a2e16; border-radius:8px; padding:10px;
  display:flex; flex-direction:column; align-items:center; gap:6px; }
.qr-label { font-size:9px; font-weight:700; color:#0a2e16; text-align:center; letter-spacing:0.3px; }

/* 도장 영역 */
.stamp-row { display:flex; gap:12px; margin-top:8px; }
.stamp-box { flex:1; border:1.5px solid #ccc; border-radius:6px; padding:8px;
  text-align:center; }
.stamp-title { font-size:9px; color:#888; margin-bottom:20px; }

/* 푸터 */
.cert-footer { background:#f8f9fa; border-top:1px solid #e5e7eb;
  padding:14px 32px; font-size:9px; color:#888; line-height:1.7; }
.cert-footer strong { color:#555; }`;

  return `<!DOCTYPE html><html lang="ko"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>방역기록 확인서 — ${shortId}</title>
<style>${css}</style></head>
<body>
<div class="print-bar no-print">
  <button class="print-btn" onclick="window.print()">🖨️ 인쇄 / PDF 저장</button>
  <span>방역기록 확인서 · 문서번호 FF-${shortId}</span>
</div>

<div class="cert">
  <!-- 헤더 -->
  <div class="cert-header">
    <div>
      <div class="cert-title-ko">방역기록 확인서</div>
      <div class="cert-title-en">FARMFLOW QUARANTINE RECORD CONFIRMATION</div>
    </div>
    <div class="cert-no">
      <div class="cert-no-label">문서번호</div>
      <div class="cert-no-val">FF-${shortId}</div>
    </div>
  </div>

  <!-- 바디 -->
  <div class="body">
    <!-- 좌측: 기록 정보 + 해시 -->
    <div class="left">

      <div class="section">
        <div class="section-title">기록 정보</div>
        <div class="kv-grid">
          <span class="kv-key">기록 ID</span>
          <span class="kv-val">${record.id}</span>
          <span class="kv-key">기록 유형</span>
          <span class="kv-val">${record.type} 방역</span>
          <span class="kv-key">기록 시각</span>
          <span class="kv-val">${recDate}</span>
          <span class="kv-key">촬영 위치</span>
          <span class="kv-val">${locationStr}</span>
          <span class="kv-key">확인서 발급</span>
          <span class="kv-val">${issueDate}</span>
        </div>
      </div>

      <div class="section">
        <div class="section-title">기록 확인 코드 (SHA-256)</div>
        <div class="hash-box">${hashDisplay}</div>
        <div style="margin-top:8px; font-size:10px; color:#666; line-height:1.6;">
          위 값은 <strong>기록 ID + 저장 시각 + 사진 주소</strong>를 SHA-256으로 계산한 값입니다.<br/>
          ${hashMatch === true ? '확인서 발급 때 같은 방식으로 다시 계산한 값과 <strong>일치</strong>했습니다.<br/>'
            : hashMatch === false ? '확인서 발급 때 다시 계산한 값과 <strong>일치하지 않았습니다</strong>(코드 저장 뒤 기록 ID·시각·사진 주소 중 하나가 바뀜).<br/>'
            : ''}
          ${HASH_LIMITS}
        </div>
      </div>

      <div class="section">
        <div class="section-title">확인자 서명</div>
        <div class="stamp-row">
          <div class="stamp-box">
            <div class="stamp-title">담당 공무원</div>
          </div>
          <div class="stamp-box">
            <div class="stamp-title">농장주</div>
          </div>
        </div>
      </div>

    </div>

    <!-- 우측: 사진 + QR -->
    <div class="right">
      ${photoUrl
        ? `<div class="photo-box"><img src="${photoUrl}" alt="방역 기록 사진"/></div>`
        : record.image_url
        ? `<div class="photo-none"><span style="font-size:28px">📷</span><span>사진을 불러오지 못했습니다</span></div>`
        : `<div class="photo-none"><span style="font-size:28px">📷</span><span>사진 없음</span></div>`
      }
      <div class="qr-wrap">
        ${qrSvg(qrData, { size: 160 })}
        <div class="qr-label">QR 스캔 시 기록 정보 확인</div>
      </div>
    </div>
  </div>

  <!-- 푸터 -->
  <div class="cert-footer">
    본 문서는 <strong>FarmFlow (팜플) AI 가축방역 관리 플랫폼</strong>에서 발급한 방역기록 확인 문서입니다.<br/>
    기록 확인 코드는 기록 저장 직후 앱이 ${HASH_SCOPE}로 계산해 저장한 SHA-256 값입니다.
  </div>
</div>
</body></html>`;
}

// ─── 메인 화면 ─────────────────────────────────────────────────────────────

export default function AuthenticityReportScreen() {
  const router = useRouter();
  const { isDemo } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [record, setRecord] = useState<DbRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [stamping, setStamping] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [pdfHtml, setPdfHtml] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    fetchRecord(id).then(setRecord).finally(() => setLoading(false));
  }, [id]);

  const handleFetchGps = async () => {
    if (isDemo || typeof navigator === 'undefined' || !navigator.geolocation || !record) return;
    setGpsLoading(true);
    setGpsError(null);
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          timeout: 20000,
          maximumAge: 0,
          enableHighAccuracy: true,
        });
      });
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      await updateRecordLocation(record.id, lat, lon);
      setRecord(prev => prev ? { ...prev, lat, lon } : prev);
    } catch {
      setGpsError('위치를 가져오지 못했습니다.\n브라우저 설정에서 위치 권한을 허용해 주세요.');
    } finally {
      setGpsLoading(false);
    }
  };

  // 저장된 확인 코드를 같은 방식으로 다시 계산해 비교 (이 화면이 실제로 확인하는 유일한 것)
  const [hashMatch, setHashMatch] = useState<boolean | null>(null);
  useEffect(() => {
    if (!record?.tx_hash) { setHashMatch(null); return; }
    let alive = true;
    computeTxHash(record.id, record.created_at, record.image_url)
      .then(h => { if (alive) setHashMatch(h === record.tx_hash); })
      .catch(() => { if (alive) setHashMatch(null); });
    return () => { alive = false; };
  }, [record?.id, record?.created_at, record?.image_url, record?.tx_hash]);

  const handleStamp = async () => {
    if (!record || record.tx_hash) return;
    setStamping(true);
    try {
      const hash = await stampTxHash(record);
      setRecord(prev => prev ? { ...prev, tx_hash: hash } : prev);
    } finally {
      setStamping(false);
    }
  };

  const handleOpen = async () => {
    if (!record) return;
    // 비공개 버킷: 문서용 사진은 인쇄할 시간을 고려해 1시간짜리 서명 URL을 열기 직전에 받는다
    const photoUrl = await signImageRef(record.image_url, SIGNED_URL_TTL_PRINT).catch(() => null);
    const html = buildCertHtml(record, hashMatch, photoUrl, isDemo);
    if (Platform.OS === 'web') { setPdfHtml(html); return; }
  };

  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(tabs)/records' as any);

  if (loading) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <Header onBack={goBack} />
        <View style={styles.center}><ActivityIndicator size="large" color={Semantic.colorBrand} /></View>
      </SafeAreaView>
    );
  }

  if (!record) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <Header onBack={goBack} />
        <View style={styles.center}><Text style={styles.empty}>기록을 찾을 수 없습니다.</Text></View>
      </SafeAreaView>
    );
  }

  const hasHash = !!record.tx_hash;
  const hasLoc  = !isDemo && record.lat != null && record.lon != null;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <Header onBack={goBack} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>

        {/* 상태 배너 */}
        <View style={[styles.statusBanner, hasHash ? styles.bannerOk : styles.bannerWarn, Shadow.sm]}>
          <Ionicons
            name={hasHash ? 'shield-checkmark' : 'shield-outline'}
            size={26}
            color={hasHash ? Semantic.colorGov : Semantic.statusCaution}
          />
          <View style={{ flex: 1 }}>
            <Text style={[styles.bannerTitle, !hasHash && { color: Semantic.statusCaution }]}>
              {!hasHash ? '아직 확인 코드가 없는 기록이에요'
                : hashMatch === false ? '저장된 확인 코드와 다시 계산한 값이 달라요'
                : hashMatch === true ? '확인 코드가 다시 계산한 값과 같아요'
                : '확인 코드를 확인하고 있어요'}
            </Text>
            <Text style={[styles.bannerSub, !hasHash && { color: Semantic.statusCaution }]}>
              {hasHash
                ? `확인 코드: ${record.tx_hash!.slice(0, 10)}…${record.tx_hash!.slice(-6)}\n${HASH_SCOPE} 기준`
                : '최근 기록은 저장할 때 확인 코드가 자동으로 만들어집니다.\n이전 기록은 오른쪽 버튼을 눌러주세요.'}
            </Text>
          </View>
          {!hasHash && (
            <TouchableOpacity style={styles.stampBtn} onPress={handleStamp} disabled={stamping}>
              {stamping
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.stampBtnText}>코드 만들기</Text>}
            </TouchableOpacity>
          )}
        </View>

        {/* 증명 항목 체크리스트 */}
        <View style={[styles.card, Shadow.sm]}>
          <Text style={styles.cardTitle}>문서에 담기는 내용</Text>
          {[
            { ok: true,           icon: 'document-text', label: '기록 종류 · 날짜 · 시각' },
            { ok: hasHash,        icon: 'finger-print',  label: '기록 확인 코드 (기록 ID·저장 시각·사진 주소로 계산한 값)' },
            { ok: hasLoc,         icon: 'location',      label: isDemo ? `촬영 위치 (${DEMO_NO_LOCATION})` : hasLoc ? `촬영 위치 (${record.lat!.toFixed(4)}°N, ${record.lon!.toFixed(4)}°E)` : '촬영 위치 (GPS 정보 없음)', isGps: !isDemo },
            { ok: true,           icon: 'qr-code',       label: 'QR코드 (스캔하면 기록 내용 확인)' },
            { ok: !!record.image_url, icon: 'camera',    label: '방역 사진' },
            { ok: true,           icon: 'pencil',        label: '서명란 (담당 공무원 · 농장주)' },
          ].map(item => (
            <View key={item.label} style={styles.checkRow}>
              <View style={[styles.checkIcon, { backgroundColor: item.ok ? Semantic.colorBrandSoft : Semantic.bgSubtle }]}>
                <Ionicons
                  name={item.icon as any}
                  size={16}
                  color={item.ok ? Semantic.colorBrand : Semantic.fgPlaceholder}
                />
              </View>
              <Text style={[styles.checkLabel, !item.ok && { color: Semantic.fgSubtle }]}>
                {item.label}
              </Text>
              {(item as any).isGps && !item.ok ? (
                <TouchableOpacity
                  style={styles.gpsAddBtn}
                  onPress={handleFetchGps}
                  disabled={gpsLoading}
                  activeOpacity={0.8}
                >
                  {gpsLoading
                    ? <ActivityIndicator size="small" color={Semantic.colorGov} />
                    : <Text style={styles.gpsAddBtnText}>위치 추가</Text>}
                </TouchableOpacity>
              ) : (
                <Ionicons
                  name={item.ok ? 'checkmark-circle' : 'ellipse-outline'}
                  size={18}
                  color={item.ok ? Semantic.colorBrand : Semantic.fgPlaceholder}
                />
              )}
            </View>
          ))}
          {gpsError && (
            <Text style={styles.gpsErrorText}>{gpsError}</Text>
          )}
        </View>

        {/* 해시 전체 표시 */}
        {hasHash && (
          <View style={[styles.hashCard, Shadow.sm]}>
            <Text style={styles.cardTitle}>기록 확인 코드</Text>
            <View style={styles.hashBox}>
              <Text style={styles.hashText}>{record.tx_hash}</Text>
            </View>
            <Text style={styles.hashDesc}>
              기록을 저장할 때 {HASH_SCOPE}로 계산해 둔 값이에요(계산 방식 이름: SHA-256). 이 화면에서 같은 방식으로 다시 계산해 저장된 값과 같은지 확인합니다.
            </Text>
            <Text style={styles.hashDesc}>{HASH_LIMITS}</Text>
          </View>
        )}

        {/* 열기 버튼 */}
        <TouchableOpacity
          style={[styles.openBtn, !hasHash && { opacity: 0.55 }, Shadow.sm]}
          onPress={handleOpen}
          disabled={!hasHash}
          activeOpacity={0.85}
        >
          <Ionicons name="document-text" size={22} color="#fff" />
          <View>
            <Text style={styles.openBtnTitle}>공무원 제시용 문서 열기</Text>
            <Text style={styles.openBtnSub}>
              {hasHash ? '인쇄하거나 화면으로 바로 보여주세요' : '확인 코드를 먼저 만들어야 해요'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="rgba(255,255,255,.7)" />
        </TouchableOpacity>

      </ScrollView>
      {pdfHtml && <PdfViewer html={pdfHtml} onClose={() => setPdfHtml(null)} />}
    </SafeAreaView>
  );
}

// ─── 헤더 ──────────────────────────────────────────────────────────────────

function Header({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={onBack} style={styles.backBtn}>
        <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={styles.headerTitle}>기록 확인서</Text>
        <Text style={styles.headerSub}>공무원 제시 · 인쇄 가능</Text>
      </View>
      <View style={{ width: 48 }} />
    </View>
  );
}

// ─── 스타일 ────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { fontSize: Typography.bodySize, color: Semantic.fgSubtle },

  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: Spacing.s2, paddingVertical: Spacing.s3,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault },
  headerSub: { fontSize: 10, color: Semantic.fgSubtle, marginTop: 1, letterSpacing: 0.3 },

  content: { padding: Spacing.s4, paddingBottom: 60, gap: Spacing.s4 },

  statusBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: Radius.lg, padding: Spacing.s4,
  },
  bannerOk:   { backgroundColor: Semantic.colorGovSoft, borderWidth: 1, borderColor: Semantic.colorGov + '33' },
  bannerWarn: { backgroundColor: Semantic.statusCautionBg, borderWidth: 1, borderColor: Semantic.statusCaution + '44' },
  bannerTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.colorGov, lineHeight: 22 },
  bannerSub:   { fontSize: Typography.captionSize, color: Semantic.colorGov, opacity: 0.8, marginTop: 6, lineHeight: 18 },
  stampBtn: {
    backgroundColor: Semantic.statusCaution, borderRadius: Radius.sm,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  stampBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },

  card: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, padding: Spacing.s4, gap: Spacing.s3 },
  cardTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault, marginBottom: 4 },

  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkIcon: { width: 32, height: 32, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  checkLabel: { flex: 1, fontSize: Typography.captionSize, color: Semantic.fgDefault, lineHeight: 18 },

  hashCard: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, padding: Spacing.s4, gap: Spacing.s3 },
  hashBox: {
    backgroundColor: Semantic.bgSubtle, borderRadius: Radius.sm, padding: Spacing.s3,
    borderLeftWidth: 3, borderLeftColor: Semantic.colorBrand,
  },
  hashText: { fontFamily: 'monospace', fontSize: 10, color: Semantic.fgDefault, lineHeight: 20 },
  hashDesc: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, lineHeight: 20, marginTop: 2 },

  gpsAddBtn: {
    backgroundColor: Semantic.colorGovSoft,
    borderRadius: Radius.pill,
    paddingHorizontal: 10, paddingVertical: 5,
    minWidth: 60, alignItems: 'center',
  },
  gpsAddBtnText: { fontSize: 12, fontWeight: '700', color: Semantic.colorGov },
  gpsErrorText: {
    fontSize: Typography.captionSize, color: Semantic.statusDanger,
    lineHeight: 18, marginTop: 2,
  },

  openBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: Semantic.colorGov, borderRadius: Radius.lg, padding: Spacing.s4,
  },
  openBtnTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: '#fff' },
  openBtnSub: { fontSize: Typography.captionSize, color: 'rgba(255,255,255,.75)', marginTop: 2 },
});
