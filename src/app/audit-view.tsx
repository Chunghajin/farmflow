import { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  ActivityIndicator, Platform, ScrollView, FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { fetchBarn, fetchBarnRecords, type DbRecord } from '../lib/db';
import type { Barn } from '../lib/supabase';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { PdfViewer } from '../components/common/PdfViewer';

// ─── HTML 생성 ─────────────────────────────────────────────────────────────

function fmt(d: string) {
  return new Date(d).toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' });
}
function fmtTime(d: string) {
  return new Date(d).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}
function fd(v?: string | null) {
  return v || '<span style="color:#bbb">-</span>';
}

function buildAuditHtml(barn: Barn, records: DbRecord[]): string {
  const disinfect = records.filter(r => r.type === '소독' || r.type === '차량');
  const vaccine   = records.filter(r => r.type === '접종');
  const manage    = records.filter(r => r.type === '점검');

  const css = `
* { box-sizing:border-box; margin:0; padding:0; font-family:'Apple SD Gothic Neo','맑은 고딕',sans-serif; }
body { background:#f4f4f4; font-size:11px; color:#111; word-break:keep-all; }
.print-bar { position:sticky; top:0; background:#0a2e16; color:#fff; padding:10px 16px;
  display:flex; align-items:center; gap:14px; z-index:100; flex-wrap:wrap; }
.print-btn { background:#fff; color:#0a2e16; border:none; border-radius:6px;
  padding:7px 18px; font-size:13px; font-weight:700; cursor:pointer; flex-shrink:0; }
.print-btn:hover { background:#e6f2eb; }
@media print { .print-bar{display:none;} body{background:#fff;word-break:normal;} .page{margin:0;box-shadow:none;padding:20px;} .rec-table-wrap{overflow-x:visible;} }
.page { background:#fff; max-width:960px; margin:16px auto; padding:20px 16px; box-shadow:0 2px 8px rgba(0,0,0,.1); }
.doc-no { text-align:right; font-size:9px; color:#666; margin-bottom:4px; }
.doc-title { font-size:18px; font-weight:900; text-align:center; color:#0a2e16; margin-bottom:14px; letter-spacing:-0.5px; white-space:nowrap; }
.meta { width:100%; border-collapse:collapse; border:2px solid #0a2e16; margin-bottom:20px; }
.meta td { padding:5px 8px; border:1px solid #ccc; font-size:11px; }
.meta td.lbl { background:#f0f7f2; font-weight:700; color:#0a2e16; width:12%; white-space:nowrap; }
.section-title { font-size:13px; font-weight:800; color:#0a2e16; border-left:4px solid #0a2e16;
  padding-left:8px; margin:20px 0 8px; }
.rec-table-wrap { overflow-x:auto; margin-bottom:24px; }
.rec-table { width:100%; border-collapse:collapse; border:2px solid #0a2e16; font-size:10.5px; min-width:500px; }
.rec-table th { background:#0a2e16; color:#fff; padding:6px 4px; font-weight:700; text-align:center; border:1px solid #1a5c30; white-space:nowrap; }
.rec-table td { padding:5px 4px; border:1px solid #d0d0d0; text-align:center; vertical-align:middle; }
.rec-table tr:nth-child(even) td { background:#f8fcf9; }
.hash-chip { font-size:9px; background:#e8f5e9; color:#1b5e20; border-radius:3px; padding:1px 5px; }
.empty { color:#bbb; text-align:center; padding:14px; font-size:11px; }
.footer { border-top:1px solid #ddd; padding-top:8px; margin-top:8px;
  font-size:8.5px; color:#999; text-align:center; line-height:1.8; }
.page-break { page-break-before:always; }`;

  const metaRows = `
    <tr>
      <td class="lbl">농장명</td><td>${barn.name}</td>
      <td class="lbl">농장 코드</td><td>${barn.farm_code ?? '-'}</td>
    </tr>
    <tr>
      <td class="lbl">주소</td><td colspan="3">${barn.address ?? '-'}</td>
    </tr>
    <tr>
      <td class="lbl">축종</td><td>${barn.kind}</td>
      <td class="lbl">사육 마릿수</td><td>${barn.head_count}두</td>
    </tr>`;

  // 별지 제6호 — 소독실시 및 출입 기록부
  const form6rows = disinfect.length === 0
    ? `<tr><td colspan="9" class="empty">기록 없음</td></tr>`
    : disinfect.map(r => {
        const d = r.form_data;
        const typeLabel = r.type === '차량' ? '차량출입' : '소독';
        return `<tr>
          <td>${fmt(r.created_at)}</td>
          <td>${fmtTime(r.created_at)}</td>
          <td>${typeLabel}</td>
          <td>${fd(d?.disinfectTarget ?? r.title)}</td>
          <td>${fd(d?.method ?? (r.type === '차량' ? d?.vehicleMethod : null))}</td>
          <td>${fd(d?.chemical ?? (r.type === '차량' ? d?.vehicleChemical : null))}</td>
          <td>${fd(d?.area)}</td>
          <td>${fd(d?.performer)}</td>
          <td>${r.tx_hash ? `<span class="hash-chip">✓ 있음</span>` : '-'}</td>
        </tr>`;
      }).join('');

  // 별지 제4호 — 주사(예방접종) 증명서
  const form4rows = vaccine.length === 0
    ? `<tr><td colspan="8" class="empty">기록 없음</td></tr>`
    : vaccine.map(r => {
        const d = r.form_data;
        return `<tr>
          <td>${fmt(r.created_at)}</td>
          <td>${fd(d?.disinfectTarget ?? r.title)}</td>
          <td>${fd(d?.vaccineKind)}</td>
          <td>${fd(d?.lotNumber)}</td>
          <td>${fd(d?.barnHeadCount)}</td>
          <td>${fd(d?.injectionMethod)}</td>
          <td>${fd(d?.performer)}</td>
          <td>${r.tx_hash ? `<span class="hash-chip">✓ 있음</span>` : '-'}</td>
        </tr>`;
      }).join('');

  // 별지 제7호 — 사육관리사항
  const form7rows = manage.length === 0
    ? `<tr><td colspan="6" class="empty">기록 없음</td></tr>`
    : manage.map(r => {
        const d = r.form_data;
        return `<tr>
          <td>${fmt(r.created_at)}</td>
          <td>${fd(d?.disinfectTarget ?? r.title)}</td>
          <td>${fd(d?.inspectionResult)}</td>
          <td>${fd(d?.defects)}</td>
          <td>${fd(d?.performer)}</td>
          <td>${r.tx_hash ? `<span class="hash-chip">✓ 있음</span>` : '-'}</td>
        </tr>`;
      }).join('');

  const issueDate = new Date().toLocaleDateString('ko-KR');

  return `<!DOCTYPE html><html lang="ko"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>방역 기록 감사 보기 — ${barn.name}</title>
<style>${css}</style></head><body>
<div class="print-bar">
  <button class="print-btn" onclick="window.print()">📄 인쇄 / PDF 저장</button>
  <span>${barn.name} 방역 기록 — 감사용 법정 양식 보기</span>
</div>
<div class="page">

  <div class="doc-no">가축전염병예방법 시행규칙 별지 서식 · 발급일: ${issueDate}</div>
  <div class="doc-title">방역 관리 기록 확인서</div>

  <table class="meta">${metaRows}</table>

  <!-- 별지 제6호: 소독실시 및 출입 기록부 -->
  <div class="section-title">별지 제6호 서식 — 소독실시 및 출입 기록부</div>
  <div class="rec-table-wrap"><table class="rec-table">
    <thead>
      <tr>
        <th>날짜</th><th>시각</th><th>구분</th><th>소독 대상</th>
        <th>소독 방법</th><th>소독 약품</th><th>면적(㎡)</th>
        <th>실시자</th><th>확인 코드</th>
      </tr>
    </thead>
    <tbody>${form6rows}</tbody>
  </table></div>

  <!-- 별지 제4호: 주사(예방접종) 증명서 -->
  <div class="section-title">별지 제4호 서식 — 주사(예방접종) 증명서</div>
  <div class="rec-table-wrap"><table class="rec-table">
    <thead>
      <tr>
        <th>접종일</th><th>접종 항목</th><th>백신 종류</th><th>로트번호</th>
        <th>두수</th><th>접종 방법</th><th>실시자</th><th>확인 코드</th>
      </tr>
    </thead>
    <tbody>${form4rows}</tbody>
  </table></div>

  <!-- 별지 제7호: 사육관리사항 -->
  <div class="section-title">별지 제7호 서식 — 사육관리사항</div>
  <div class="rec-table-wrap"><table class="rec-table">
    <thead>
      <tr>
        <th>점검일</th><th>점검 항목</th><th>점검 결과</th>
        <th>불량 사항</th><th>점검자</th><th>확인 코드</th>
      </tr>
    </thead>
    <tbody>${form7rows}</tbody>
  </table></div>

  <div class="footer">
    본 문서는 FarmFlow 앱(AI 가축방역 관리 플랫폼)에서 자동 생성한 감사용 방역 기록 확인서입니다.<br/>
    가축전염병예방법 시행규칙 제20조 제9항에 따라 전자적 방법으로 기록·보관되었으며, 최종 기재일로부터 1년간 보관 의무가 있습니다.<br/>
    ✓ 표시는 기록 확인 코드(기록 ID·저장 시각·사진 주소의 SHA-256)가 저장된 기록입니다. 사진 파일과 기록 내용은 계산에 들어가지 않아 기록 전체가 바뀌지 않았다는 보증은 아니며, 외부 기관 인증이나 블록체인 기록이 아닙니다.
  </div>
</div>
</body></html>`;
}

// ─── 메인 화면 ─────────────────────────────────────────────────────────────

export default function AuditViewScreen() {
  const router = useRouter();
  const { barnId } = useLocalSearchParams<{ barnId: string }>();
  const [barn, setBarn]       = useState<Barn | null>(null);
  const [records, setRecords] = useState<DbRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [pdfHtml, setPdfHtml] = useState<string | null>(null);

  const now = new Date();
  const [filterYear,  setFilterYear]  = useState(now.getFullYear());
  const [filterMonth, setFilterMonth] = useState(now.getMonth()); // 0-based

  useEffect(() => {
    if (!barnId) return;
    Promise.all([fetchBarn(barnId), fetchBarnRecords(barnId, 0)])
      .then(([b, recs]) => { setBarn(b); setRecords(recs); })
      .finally(() => setLoading(false));
  }, [barnId]);

  const prevMonth = () => {
    if (filterMonth === 0) { setFilterYear(y => y - 1); setFilterMonth(11); }
    else setFilterMonth(m => m - 1);
  };
  const nextMonth = () => {
    if (filterMonth === 11) { setFilterYear(y => y + 1); setFilterMonth(0); }
    else setFilterMonth(m => m + 1);
  };

  // 선택된 달 기록만 필터
  const filteredRecords = records.filter(r => {
    const d = new Date(r.created_at);
    return d.getFullYear() === filterYear && d.getMonth() === filterMonth;
  });

  const handleOpen = () => {
    if (!barn) return;
    const html = buildAuditHtml(barn, filteredRecords);
    if (Platform.OS === 'web') { setPdfHtml(html); return; }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <Header title="감사 모드" onBack={() => router.back()} />
        <View style={styles.center}><ActivityIndicator size="large" color={Semantic.colorBrand} /></View>
      </SafeAreaView>
    );
  }

  if (!barn) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <Header title="감사 모드" onBack={() => router.back()} />
        <View style={styles.center}><Text style={styles.empty}>축사 정보를 찾을 수 없습니다.</Text></View>
      </SafeAreaView>
    );
  }

  const disinfect = filteredRecords.filter(r => r.type === '소독' || r.type === '차량');
  const vaccine   = filteredRecords.filter(r => r.type === '접종');
  const manage    = filteredRecords.filter(r => r.type === '점검');

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <Header title="감사 모드" sub={barn.name} onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>

        {/* 월 선택기 */}
        <View style={[styles.monthNav, Shadow.sm]}>
          <TouchableOpacity onPress={prevMonth} style={styles.navArrow}>
            <Ionicons name="chevron-back" size={22} color={Semantic.colorBrand} />
          </TouchableOpacity>
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.monthTitle}>{filterYear}년 {filterMonth + 1}월</Text>
            <Text style={styles.monthSub}>{filteredRecords.length}건 · 법정 양식 출력 대상</Text>
          </View>
          <TouchableOpacity onPress={nextMonth} style={styles.navArrow}>
            <Ionicons name="chevron-forward" size={22} color={Semantic.colorBrand} />
          </TouchableOpacity>
        </View>

        {/* 안내 배너 */}
        <View style={[styles.infoBanner, Shadow.sm]}>
          <Ionicons name="shield-checkmark" size={22} color={Semantic.colorGov} />
          <View style={{ flex: 1 }}>
            <Text style={styles.infoTitle}>방역관·담당 공무원 제시용</Text>
            <Text style={styles.infoDesc}>
              가축전염병예방법 시행규칙 별지 서식과 동일한 레이아웃으로 생성됩니다.
              전자적 보관은 시행규칙 제20조 제9항에 의해 종이 장부와 동일한 효력을 가집니다.
            </Text>
          </View>
        </View>

        {/* 서식별 기록 현황 */}
        <View style={[styles.card, Shadow.sm]}>
          <Text style={styles.cardTitle}>포함되는 서식</Text>
          {[
            { no: '별지 제6호', name: '소독실시 및 출입 기록부', count: disinfect.length, color: Semantic.colorBrand },
            { no: '별지 제4호', name: '주사(예방접종) 증명서',   count: vaccine.length,   color: Semantic.colorBrand           },
            { no: '별지 제7호', name: '사육관리사항',            count: manage.length,    color: Semantic.statusCaution },
          ].map(item => (
            <View key={item.no} style={styles.formRow}>
              <View style={[styles.formBadge, { backgroundColor: item.color + '18' }]}>
                <Text style={[styles.formNo, { color: item.color }]}>{item.no}</Text>
              </View>
              <Text style={styles.formName} numberOfLines={1}>{item.name}</Text>
              <Text style={[styles.formCount, { color: item.color }]}>{item.count}건</Text>
            </View>
          ))}
        </View>

        {/* 기록 확인 코드 현황 */}
        <View style={[styles.card, Shadow.sm]}>
          <Text style={styles.cardTitle}>기록 확인 코드 현황</Text>
          <View style={styles.hashRow}>
            <View style={styles.hashStat}>
              <Text style={styles.hashNum}>{records.filter(r => r.tx_hash).length}</Text>
              <Text style={styles.hashLabel}>코드 있음</Text>
            </View>
            <View style={styles.hashDivider} />
            <View style={styles.hashStat}>
              <Text style={[styles.hashNum, { color: Semantic.fgSubtle }]}>
                {records.filter(r => !r.tx_hash).length}
              </Text>
              <Text style={styles.hashLabel}>코드 없음</Text>
            </View>
            <View style={styles.hashDivider} />
            <View style={styles.hashStat}>
              <Text style={styles.hashNum}>{records.length}</Text>
              <Text style={styles.hashLabel}>전체 기록</Text>
            </View>
          </View>
        </View>

        {/* 열기 버튼 */}
        <TouchableOpacity style={[styles.openBtn, Shadow.sm]} onPress={handleOpen} activeOpacity={0.85}>
          <Ionicons name="document-text" size={22} color={Semantic.fgOnBrand} />
          <View>
            <Text style={styles.openBtnTitle}>법정 양식 감사 문서 열기</Text>
            <Text style={styles.openBtnSub}>인쇄하거나 공무원에게 화면으로 제시하세요</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="rgba(255,255,255,0.7)" />
        </TouchableOpacity>

      </ScrollView>
      {pdfHtml && <PdfViewer html={pdfHtml} onClose={() => setPdfHtml(null)} />}
    </SafeAreaView>
  );
}

// ─── 헤더 ──────────────────────────────────────────────────────────────────

function Header({ title, sub, onBack }: { title: string; sub?: string; onBack: () => void }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={onBack} style={styles.backBtn}>
        <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={styles.headerTitle}>{title}</Text>
        {sub && <Text style={styles.headerSub}>{sub}</Text>}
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
  headerSub: { fontSize: 11, color: Semantic.fgSubtle, marginTop: 1 },

  content: { padding: Spacing.s4, paddingBottom: 60, gap: Spacing.s4 },

  infoBanner: {
    flexDirection: 'row', gap: 12, alignItems: 'flex-start',
    backgroundColor: Semantic.colorGovSoft, borderRadius: Radius.lg,
    padding: Spacing.s4,
    borderWidth: 1, borderColor: Semantic.colorGov + '33',
  },
  infoTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.colorGov, marginBottom: 4 },
  infoDesc: { fontSize: Typography.captionSize, color: Semantic.colorGov, opacity: 0.8, lineHeight: 18 },

  card: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, padding: Spacing.s4, gap: Spacing.s3 },
  cardTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault, marginBottom: 4 },

  formRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  formBadge: { borderRadius: Radius.sm, paddingHorizontal: 8, paddingVertical: 3 },
  formNo: { fontSize: 11, fontWeight: '700' },
  formName: { flex: 1, fontSize: Typography.captionSize, color: Semantic.fgDefault },
  formCount: { fontSize: Typography.bodySize, fontWeight: '700' },

  hashRow: { flexDirection: 'row', alignItems: 'center' },
  hashStat: { flex: 1, alignItems: 'center', gap: 4 },
  hashNum: { fontSize: 28, fontWeight: '800', color: Semantic.colorBrand },
  hashLabel: { fontSize: Typography.captionSize, color: Semantic.fgSubtle },
  hashDivider: { width: 1, height: 40, backgroundColor: Semantic.hairline },

  openBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: Semantic.colorBrand, borderRadius: Radius.lg,
    padding: Spacing.s4,
  },
  openBtnTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgOnBrand },
  openBtnSub: { fontSize: Typography.captionSize, color: 'rgba(255,255,255,0.75)', marginTop: 2 },

  monthNav: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg,
    paddingVertical: Spacing.s3, paddingHorizontal: Spacing.s3,
  },
  navArrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { fontSize: Typography.labelSize, fontWeight: '800', color: Semantic.fgDefault },
  monthSub: { fontSize: Typography.captionSize, color: Semantic.colorBrand, marginTop: 2, fontWeight: '600' },
});
