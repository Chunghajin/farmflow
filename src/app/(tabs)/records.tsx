import { useEffect, useState, useCallback } from 'react';
import {
  ScrollView, View, Text, TouchableOpacity, StyleSheet,
  ActivityIndicator, Image, Modal, FlatList,
} from 'react-native';
import { useScaledStyles } from '../../lib/font-size';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { fetchRecords, groupByDay, recordMeta, type DbRecord, type RecordGroup } from '../../lib/db';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../../lib/theme';
import { PdfViewer } from '../../components/common/PdfViewer';
import { useSignedImageUrls } from '../../lib/storage-image';
import LoadingImage from '../../components/common/LoadingImage';

// ─── 상수 ──────────────────────────────────────────────────────────────────

type Filter   = 'all' | 'pending' | 'done';
type ViewMode = 'feed' | 'monthly';

const TYPES = ['소독', '차량', '접종', '점검'] as const;
const TYPE_SHORT: Record<string, string> = { 소독: '소독', 차량: '차량', 접종: '접종', 점검: '점검' };
const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

const ACCENT_COLOR: Record<string, string> = {
  forest: Semantic.colorBrand, info: Semantic.statusInfo,
  caution: Semantic.statusCaution, danger: Semantic.statusDanger,
};
const ACCENT_BG: Record<string, string> = {
  forest: Semantic.colorBrandSoft, info: Semantic.statusInfoBg,
  caution: Semantic.statusCautionBg, danger: Semantic.statusDangerBg,
};

// ─── 헬퍼 ──────────────────────────────────────────────────────────────────

function toDateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysInMonth(y: number, m: number) {
  return new Date(y, m + 1, 0).getDate();
}

// ─── 피드 카드 ─────────────────────────────────────────────────────────────

function StatusChip({ confirmed }: { confirmed: boolean }) {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  return (
    <View style={[styles.statusChip, confirmed ? styles.chipDone : styles.chipPending]}>
      {confirmed
        ? <Ionicons name="checkmark" size={11} color={Semantic.statusSuccess} />
        : <View style={[styles.chipDot, { backgroundColor: Semantic.statusCaution }]} />}
      <Text style={[styles.chipText, { color: confirmed ? Semantic.statusSuccess : Semantic.statusCaution }]}>
        {confirmed ? '확인 완료' : '미확인'}
      </Text>
    </View>
  );
}

// photoUri: 서명 URL(비공개 버킷). 아직 없으면 자리표시자를 보여 준다
function PhotoCard({ item, photoUri, photoPending, onPhotoError, onPress }: {
  item: DbRecord; photoUri?: string; photoPending?: boolean; onPhotoError?: () => void; onPress: () => void;
}) {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const { icon, accent } = recordMeta(item.type);
  const fg = ACCENT_COLOR[accent] ?? Semantic.colorBrand;
  const bg = ACCENT_BG[accent] ?? Semantic.colorBrandSoft;
  const timeStr = new Date(item.created_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  return (
    <TouchableOpacity style={[styles.photoCard, Shadow.sm]} onPress={onPress} activeOpacity={0.85}>
      <View style={styles.photoThumb}>
        {item.image_url && (photoUri || photoPending)
          ? <LoadingImage uri={photoUri} pending={photoPending} style={StyleSheet.absoluteFill} onError={onPhotoError} />
          : <View style={[styles.photoThumbPlaceholder, { backgroundColor: bg }]}><Ionicons name={icon as any} size={32} color={fg} /></View>
        }
      </View>
      <View style={styles.photoContent}>
        <View style={[styles.typeChip, { backgroundColor: Semantic.colorBrandSoft, alignSelf: 'flex-start', marginBottom: 6 }]}>
          <Ionicons name={icon as any} size={12} color={Semantic.colorBrand} />
          <Text style={styles.typeChipText}>{item.type}</Text>
        </View>
        <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.cardTime}>{timeStr}</Text>
        <View style={{ marginTop: 'auto' as any, paddingTop: 8 }}>
          <StatusChip confirmed={!!item.tx_hash} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

function VideoCard({ item, onPress }: { item: DbRecord; onPress: () => void }) {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const { icon } = recordMeta(item.type);
  const timeStr = new Date(item.created_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  return (
    <TouchableOpacity style={[styles.videoCard, Shadow.sm]} onPress={onPress} activeOpacity={0.85}>
      <View style={styles.typeChipRow}>
        <View style={[styles.typeChip, { backgroundColor: Semantic.colorBrandSoft }]}>
          <Ionicons name={icon as any} size={12} color={Semantic.colorBrand} />
          <Text style={styles.typeChipText}>{item.type}</Text>
        </View>
      </View>
      <View style={styles.thumbArea}>
        <View style={styles.playCircle}><Ionicons name="play" size={24} color="#fff" /></View>
      </View>
      <View style={styles.cardFooter}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
          <Text style={styles.cardTime}>{timeStr}</Text>
        </View>
        <StatusChip confirmed={!!item.tx_hash} />
      </View>
    </TouchableOpacity>
  );
}

// ─── 월별 HTML 빌더 (인쇄/PDF용) ─────────────────────────────────────────

function buildMonthlyHtml(year: number, month: number, monthItems: DbRecord[]): string {
  const numDays = new Date(year, month + 1, 0).getDate();
  const monthLabel = `${year}년 ${month + 1}월`;
  const now = new Date().toLocaleString('ko-KR');
  const DAY_KO_LOCAL = ['일', '월', '화', '수', '목', '금', '토'];

  // 집계
  const byDay = new Map<string, Map<string, DbRecord[]>>();
  for (const r of monthItems) {
    const d = new Date(r.created_at);
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    if (!byDay.has(key)) byDay.set(key, new Map());
    const tm = byDay.get(key)!;
    if (!tm.has(r.type)) tm.set(r.type, []);
    tm.get(r.type)!.push(r);
  }
  const typeCounts: Record<string, number> = {};
  for (const r of monthItems) typeCounts[r.type] = (typeCounts[r.type] ?? 0) + 1;

  const rows = Array.from({ length: numDays }, (_, i) => {
    const day = i + 1;
    const d = new Date(year, month, day);
    const key = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    const dow = DAY_KO_LOCAL[d.getDay()];
    const isWeekend = d.getDay() === 0 || d.getDay() === 6;
    const tm = byDay.get(key);
    const total = tm ? Array.from(tm.values()).reduce((s, a) => s + a.length, 0) : 0;
    const cell = (t: string) => {
      const c = tm?.get(t)?.length ?? 0;
      return c > 0 ? `<td class="check">${c > 1 ? c : '✓'}</td>` : `<td></td>`;
    };
    const cls = isWeekend ? 'weekend' : (total > 0 ? 'has-record' : '');
    return `<tr class="${cls}">
      <td class="date-cell">${day}<span class="dow">${dow}</span></td>
      ${TYPES.map(t => cell(t)).join('')}
      <td class="total-cell">${total > 0 ? total : ''}</td>
    </tr>`;
  }).join('\n');

  const summaryChips = Object.entries(typeCounts)
    .map(([t, c]) => `<span class="chip">${t} ${c}건</span>`).join('');

  return `<!DOCTYPE html><html lang="ko"><head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>방역 기록 - ${monthLabel}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Apple SD Gothic Neo', '맑은 고딕', sans-serif; padding: 0; color: #1a1a1a; font-size: 13px; word-break: keep-all; }
  .print-bar { position:sticky; top:0; background:#0a2e16; color:#fff; padding:10px 16px; display:flex; gap:14px; align-items:center; z-index:100; }
  .print-btn { background:#fff; color:#0a2e16; border:none; border-radius:6px; padding:7px 16px; font-size:13px; font-weight:700; cursor:pointer; flex-shrink:0; }
  .page-content { padding: 20px 16px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 6px; border-bottom: 3px solid #0f4da6; padding-bottom: 12px; margin-bottom: 16px; }
  .title { font-size: 20px; font-weight: 800; color: #0f4da6; white-space: nowrap; }
  .subtitle { font-size: 11px; color: #64748b; margin-top: 3px; }
  .meta { font-size: 11px; color: #64748b; line-height: 1.6; }
  .summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; padding: 10px 14px; background: #f0fdf4; border-radius: 8px; border: 1px solid #86efac; }
  .summary-total { font-size: 16px; font-weight: 800; color: #16a34a; white-space: nowrap; }
  .chip { background: #dcfce7; color: #16a34a; font-weight: 700; font-size: 11px; border-radius: 999px; padding: 3px 10px; }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; min-width: 280px; }
  th { background: #0a2e16; color: #fff; font-weight: 700; padding: 7px 3px; text-align: center; font-size: 10px; white-space: nowrap; }
  td { border: 1px solid #e2e8f0; padding: 4px 2px; text-align: center; height: 26px; }
  tr.weekend td { color: #dc2626; background: #fef2f2; }
  tr.has-record td { background: #f0fdf4; }
  .date-cell { text-align: left; padding-left: 8px; font-weight: 600; white-space: nowrap; }
  .dow { font-size: 9px; color: #94a3b8; margin-left: 3px; }
  tr.weekend .dow { color: #fca5a5; }
  .check { color: #16a34a; font-weight: 800; }
  .total-cell { font-weight: 800; color: #205030; }
  .footer { margin-top: 16px; font-size: 10px; color: #94a3b8; text-align: right; border-top: 1px solid #e2e8f0; padding-top: 8px; }
  @media print {
    @page { margin: 1cm; size: A4; }
    body { word-break: normal; }
    .print-bar { display: none !important; }
    .page-content { padding: 0; }
    .table-wrap { overflow-x: visible; }
  }
</style>
</head><body>
<div class="print-bar">
  <button class="print-btn" onclick="window.print()">🖨️ 인쇄 / PDF 저장</button>
  <span>${monthLabel} 방역 기록 월별 현황</span>
</div>
<div class="page-content">
<div class="header">
  <div>
    <div class="title">방역 기록 월별 현황</div>
    <div class="subtitle">${monthLabel} · 가축전염병예방법 시행규칙</div>
  </div>
  <div class="meta">출력일: ${now}</div>
</div>
<div class="summary">
  <span class="summary-total">총 ${monthItems.length}건</span>
  ${summaryChips || '<span style="color:#94a3b8">기록 없음</span>'}
</div>
<div class="table-wrap">
<table>
  <thead>
    <tr>
      <th style="min-width:52px">날짜</th>
      ${TYPES.map(t => `<th style="min-width:44px">${t}</th>`).join('')}
      <th style="min-width:36px">합계</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>
</div>
<div class="footer">FarmFlow · ${now} 생성</div>
</div>
</body></html>`;
}

// ─── 월별 뷰 ───────────────────────────────────────────────────────────────

function MonthlyView({
  allItems,
  onPressRecord,
}: {
  allItems: DbRecord[];
  onPressRecord: (id: string) => void;
}) {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const now = new Date();
  const [year,  setYear]  = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth()); // 0-based
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [pdfHtml, setPdfHtml] = useState<string | null>(null);

  const prevMonth = () => {
    if (month === 0) { setYear(y => y - 1); setMonth(11); }
    else setMonth(m => m - 1);
  };
  const nextMonth = () => {
    if (month === 11) { setYear(y => y + 1); setMonth(0); }
    else setMonth(m => m + 1);
  };

  const openPdf = () => {
    setPdfHtml(buildMonthlyHtml(year, month, monthItems));
  };

  // 이 달 기록만 필터
  const monthItems = allItems.filter(r => {
    const d = new Date(r.created_at);
    return d.getFullYear() === year && d.getMonth() === month;
  });

  // dateKey → type → records 맵
  const byDay = new Map<string, Map<string, DbRecord[]>>();
  for (const r of monthItems) {
    const key = toDateKey(new Date(r.created_at));
    if (!byDay.has(key)) byDay.set(key, new Map());
    const typeMap = byDay.get(key)!;
    if (!typeMap.has(r.type)) typeMap.set(r.type, []);
    typeMap.get(r.type)!.push(r);
  }

  const total = monthItems.length;
  // 요약은 모든 유형(건강·교육·체크리스트 등 포함)을 센다. 예전에는 소독·차량·접종·점검만 보여 총 건수와 안 맞아 보였다(QA K, 2026-11-30)
  const typeOrder = (t: string) => { const i = (TYPES as readonly string[]).indexOf(t); return i < 0 ? 99 : i; };
  const typeCounts = [...monthItems.reduce((m, r) => m.set(r.type, (m.get(r.type) ?? 0) + 1), new Map<string, number>())]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => typeOrder(a.type) - typeOrder(b.type) || b.count - a.count);
  const numDays = daysInMonth(year, month);
  const days = Array.from({ length: numDays }, (_, i) => i + 1);

  // 선택된 날 기록
  const selectedRecords = selectedKey
    ? (byDay.get(selectedKey)
        ? Array.from(byDay.get(selectedKey)!.values()).flat()
        : [])
    : [];

  return (
    <>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.monthContent} showsVerticalScrollIndicator={false}>

        {/* 월 네비게이터 */}
        <View style={[styles.monthNav, Shadow.sm]}>
          <TouchableOpacity onPress={prevMonth} style={styles.navArrow}>
            <Ionicons name="chevron-back" size={22} color={Semantic.colorBrand} />
          </TouchableOpacity>
          <Text style={styles.monthTitle}>{year}년 {month + 1}월</Text>
          <View style={styles.monthNavRight}>
            <TouchableOpacity onPress={nextMonth} style={styles.navArrow}>
              <Ionicons name="chevron-forward" size={22} color={Semantic.colorBrand} />
            </TouchableOpacity>
            <TouchableOpacity onPress={openPdf} style={styles.printBtn} activeOpacity={0.75}>
              <Ionicons name="print-outline" size={18} color={Semantic.colorGov} />
              <Text style={styles.printBtnText}>인쇄·PDF</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 이달 요약 */}
        <View style={[styles.summaryCard, Shadow.sm]}>
          <Text style={styles.summaryTotal}>총 {total}건</Text>
          <View style={styles.summaryChips}>
            {typeCounts.filter(t => t.count > 0).map(t => (
              <View key={t.type} style={styles.summaryChip}>
                <Text style={styles.summaryChipType}>{t.type}</Text>
                <Text style={styles.summaryChipCount}>{t.count}</Text>
              </View>
            ))}
            {total === 0 && <Text style={styles.summaryEmpty}>이 달 기록이 없습니다</Text>}
          </View>
        </View>

        {/* 엑셀 테이블 */}
        <View style={[styles.tableWrap, Shadow.sm]}>
          {/* 헤더 */}
          <View style={[styles.tableRow, styles.tableHeader]}>
            <Text style={[styles.thCell, styles.dateCell]}>날짜</Text>
            {TYPES.map(t => (
              <Text key={t} style={[styles.thCell, styles.typeCell]}>{TYPE_SHORT[t]}</Text>
            ))}
            <Text style={[styles.thCell, styles.typeCell]}>그 밖</Text>
            <Text style={[styles.thCell, styles.totalCell]}>합계</Text>
          </View>

          {/* 데이터 행 */}
          {days.map(day => {
            const d   = new Date(year, month, day);
            const key = toDateKey(d);
            const dow = DAY_KO[d.getDay()];
            const isWeekend = d.getDay() === 0 || d.getDay() === 6;
            const typeMap = byDay.get(key);
            const rowTotal = typeMap
              ? Array.from(typeMap.values()).reduce((s, a) => s + a.length, 0)
              : 0;
            const hasRecord = rowTotal > 0;
            const isSelected = selectedKey === key;

            return (
              <TouchableOpacity
                key={day}
                style={[
                  styles.tableRow,
                  hasRecord && styles.tableRowActive,
                  isSelected && styles.tableRowSelected,
                ]}
                onPress={() => setSelectedKey(isSelected ? null : key)}
                activeOpacity={hasRecord ? 0.75 : 1}
                disabled={!hasRecord}
              >
                <View style={styles.dateCell}>
                  <Text style={[styles.dateDayNum, isWeekend && styles.weekend, !hasRecord && styles.dimText]}>
                    {day}
                  </Text>
                  <Text style={[styles.dateDow, isWeekend && styles.weekend, !hasRecord && styles.dimText]}>
                    {dow}
                  </Text>
                </View>

                {TYPES.map(t => {
                  const count = typeMap?.get(t)?.length ?? 0;
                  return (
                    <View key={t} style={styles.typeCell}>
                      {count > 0 ? (
                        <View style={styles.checkCircle}>
                          <Text style={styles.checkCount}>{count > 1 ? count : '✓'}</Text>
                        </View>
                      ) : null}
                    </View>
                  );
                })}

                {/* 그 밖: 건강·교육·체크리스트 등 위 네 열에 없는 유형 (합계와 맞추려고) */}
                {(() => {
                  const other = typeMap
                    ? Array.from(typeMap.entries()).filter(([t]) => !(TYPES as readonly string[]).includes(t)).reduce((n, [, a]) => n + a.length, 0)
                    : 0;
                  return (
                    <View style={styles.typeCell}>
                      {other > 0 ? <Text style={styles.otherCount}>{other}</Text> : null}
                    </View>
                  );
                })()}

                <View style={styles.totalCell}>
                  {rowTotal > 0 && (
                    <Text style={styles.rowTotal}>{rowTotal}</Text>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

      </ScrollView>

      {/* 날짜 탭 → 기록 모달 */}
      <Modal
        visible={!!selectedKey}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedKey(null)}
      >
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setSelectedKey(null)} />
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>
            {selectedKey ? `${year}년 ${month + 1}월 ${selectedKey.split('-')[2]}일 기록` : ''}
          </Text>
          <FlatList
            data={selectedRecords}
            keyExtractor={r => r.id}
            contentContainerStyle={{ gap: 10, paddingBottom: 20 }}
            renderItem={({ item }) => {
              const { icon, accent } = recordMeta(item.type);
              const fg = ACCENT_COLOR[accent] ?? Semantic.colorBrand;
              const bg = ACCENT_BG[accent] ?? Semantic.colorBrandSoft;
              const t = new Date(item.created_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
              return (
                <TouchableOpacity
                  style={[styles.modalRecord, Shadow.sm]}
                  onPress={() => { setSelectedKey(null); onPressRecord(item.id); }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.modalRecordIcon, { backgroundColor: bg }]}>
                    <Ionicons name={icon as any} size={20} color={fg} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalRecordTitle}>{item.title}</Text>
                    <Text style={styles.modalRecordTime}>{t}</Text>
                  </View>
                  {item.tx_hash && <Ionicons name="shield-checkmark" size={16} color={Semantic.colorGov} />}
                  <Ionicons name="chevron-forward" size={16} color={Semantic.fgPlaceholder} />
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </Modal>
      {pdfHtml && <PdfViewer html={pdfHtml} onClose={() => setPdfHtml(null)} />}
    </>
  );
}

// ─── 메인 화면 ─────────────────────────────────────────────────────────────

export default function RecordsScreen() {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const router = useRouter();
  const { userId } = useAuth();
  const [groups,   setGroups]   = useState<RecordGroup[]>([]);
  const [allItems, setAllItems] = useState<DbRecord[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState<string | null>(null);
  const [filter,   setFilter]   = useState<Filter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('feed');

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    fetchRecords(userId)
      .then(data => { setAllItems(data); setGroups(groupByDay(data)); })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [userId]);

  const handlePressRecord = useCallback((id: string) => {
    router.push(`/record-detail?id=${id}` as any);
  }, [router]);

  // 목록 사진은 한 번에 서명하고, 화면에 다시 들어오면 새로 받는다(만료 10분)
  const { urlFor, retry: retryPhotos, signing: photosSigning } = useSignedImageUrls(allItems.map(r => r.image_url));

  const pendingCount = allItems.filter(r => !r.tx_hash).length;
  const doneCount    = allItems.filter(r => !!r.tx_hash).length;

  const filteredGroups: RecordGroup[] = groups.map(g => ({
    ...g,
    items: g.items.filter(item => {
      if (filter === 'pending') return !item.tx_hash;
      if (filter === 'done')    return !!item.tx_hash;
      return true;
    }),
  })).filter(g => g.items.length > 0);

  const FILTERS: { key: Filter; label: string; count: number }[] = [
    { key: 'all',     label: '전체',     count: allItems.length },
    { key: 'pending', label: '미확인',   count: pendingCount    },
    { key: 'done',    label: '확인 완료', count: doneCount       },
  ];

  return (
    <SafeAreaView style={styles.root} edges={['top']}>

      {/* 헤더 */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>기록</Text>
        {/* 뷰 모드 토글 */}
        <View style={styles.viewToggle}>
          <TouchableOpacity
            style={[styles.toggleBtn, viewMode === 'feed' && styles.toggleBtnActive]}
            onPress={() => setViewMode('feed')}
          >
            <Ionicons name="list" size={16} color={viewMode === 'feed' ? '#fff' : Semantic.fgMuted} />
            <Text style={[styles.toggleText, viewMode === 'feed' && styles.toggleTextActive]}>최근 기록</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.toggleBtn, viewMode === 'monthly' && styles.toggleBtnActive]}
            onPress={() => setViewMode('monthly')}
          >
            <Ionicons name="calendar" size={16} color={viewMode === 'monthly' ? '#fff' : Semantic.fgMuted} />
            <Text style={[styles.toggleText, viewMode === 'monthly' && styles.toggleTextActive]}>월별</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 피드 필터 바 (피드 모드에서만) */}
      {viewMode === 'feed' && (
        <View style={styles.filterBar}>
          {FILTERS.map(f => {
            const active = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilter(f.key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {f.label} {f.count}
                </Text>
                {f.key === 'pending' && f.count > 0 && !active && <View style={styles.pendingIndicator} />}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color={Semantic.statusDanger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : viewMode === 'monthly' ? (
        <MonthlyView allItems={allItems} onPressRecord={handlePressRecord} />
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {filteredGroups.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="videocam-outline" size={64} color={Semantic.fgPlaceholder} />
              <Text style={styles.emptyTitle}>기록이 없습니다</Text>
              <Text style={styles.emptySub}>
                {filter === 'pending' ? '미확인 기록이 없습니다.' :
                 filter === 'done'    ? '확인 완료된 기록이 없습니다.' :
                 'CCTV 또는 직접 촬영 후 기록이 이곳에 쌓입니다.'}
              </Text>
            </View>
          ) : (
            filteredGroups.map(group => (
              <View key={group.day}>
                <Text style={styles.dayLabel}>{group.day}</Text>
                <View style={styles.cardGroup}>
                  {group.items.map(item => item.video_url ? (
                    <VideoCard key={item.id} item={item}
                      onPress={() => router.push(`/record-video?id=${item.id}` as any)} />
                  ) : (
                    <PhotoCard key={item.id} item={item}
                      photoUri={urlFor(item.image_url)} photoPending={photosSigning} onPhotoError={retryPhotos}
                      onPress={() => handlePressRecord(item.id)} />
                  ))}
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

// ─── 스타일 ────────────────────────────────────────────────────────────────

const COL_DATE  = 56;
const COL_TYPE  = 46;   // "그 밖" 열을 더해 5열(56 + 46×5 + 36 = 322, 375px 화면 안)
const COL_TOTAL = 36;

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  header: {
    height: 64, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', paddingHorizontal: Spacing.s4,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  headerTitle: { fontSize: Typography.h3Size, fontWeight: Typography.h3Weight, color: Semantic.fgDefault, letterSpacing: -0.3 },

  viewToggle: { flexDirection: 'row', gap: 4, backgroundColor: Semantic.bgSubtle, borderRadius: Radius.pill, padding: 3 },
  toggleBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radius.pill },
  toggleBtnActive: { backgroundColor: Semantic.colorBrand },
  toggleText: { fontSize: 12, fontWeight: '600', color: Semantic.fgMuted },
  toggleTextActive: { color: '#fff' },

  filterBar: {
    flexDirection: 'row', gap: 8,
    paddingHorizontal: Spacing.s5, paddingVertical: Spacing.s3,
    backgroundColor: Semantic.bgSurface,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
  },
  filterChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: Radius.pill, backgroundColor: Semantic.bgSubtle,
    borderWidth: 1.5, borderColor: Semantic.hairline,
  },
  filterChipActive: { backgroundColor: Semantic.colorBrand, borderColor: Semantic.colorBrand },
  filterChipText: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgMuted },
  filterChipTextActive: { color: Semantic.fgOnBrand },
  pendingIndicator: { width: 6, height: 6, borderRadius: 3, backgroundColor: Semantic.statusCaution },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.s3 },
  errorText: { fontSize: Typography.bodySize, color: Semantic.statusDanger, textAlign: 'center' },
  scroll: { flex: 1 },
  content: { padding: Spacing.s5, paddingBottom: Spacing.s10, gap: Spacing.s5 },
  dayLabel: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgSubtle, paddingHorizontal: Spacing.s1, paddingBottom: Spacing.s3 },
  cardGroup: { gap: Spacing.s3 },

  // 월별 뷰
  monthContent: { padding: Spacing.s4, gap: Spacing.s4, paddingBottom: 60 },

  monthNav: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, paddingVertical: Spacing.s3, paddingHorizontal: Spacing.s4,
  },
  navArrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { fontSize: Typography.h3Size, fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.5 },
  monthNavRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  printBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radius.pill,
    backgroundColor: Semantic.colorGovSoft,
    borderWidth: 1, borderColor: Semantic.colorGov + '44',
  },
  printBtnText: { fontSize: 11, fontWeight: '700', color: Semantic.colorGov },

  summaryCard: {
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg,
    padding: Spacing.s4, flexDirection: 'row', alignItems: 'center', gap: Spacing.s3,
  },
  summaryTotal: { fontSize: 22, fontWeight: '800', color: Semantic.colorBrand, minWidth: 50 },
  summaryChips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  summaryChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: Semantic.colorBrandSoft, borderRadius: Radius.pill,
    paddingHorizontal: 10, paddingVertical: 4,
  },
  summaryChipType: { fontSize: 11, fontWeight: '700', color: Semantic.colorBrand },
  summaryChipCount: { fontSize: 11, fontWeight: '800', color: Semantic.colorBrand },
  summaryEmpty: { fontSize: Typography.captionSize, color: Semantic.fgPlaceholder },

  tableWrap: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, overflow: 'hidden' },
  tableRow: {
    flexDirection: 'row', alignItems: 'center',
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    minHeight: 38,
  },
  tableHeader: { backgroundColor: '#0a2e16', minHeight: 36 },
  tableRowActive: { backgroundColor: Semantic.colorBrandSoft },
  tableRowSelected: { backgroundColor: Semantic.colorBrand + '22' },
  thCell: { fontSize: 10, fontWeight: '800', color: '#fff', textAlign: 'center' },
  dateCell: { width: COL_DATE, paddingLeft: 10, flexDirection: 'row', alignItems: 'center', gap: 4 } as any,
  typeCell: { width: COL_TYPE, alignItems: 'center', justifyContent: 'center' } as any,
  totalCell: { width: COL_TOTAL, alignItems: 'center', justifyContent: 'center' } as any,
  otherCount: { fontSize: 12, fontWeight: '700', color: Semantic.fgSubtle },
  dateDayNum: { fontSize: 14, fontWeight: '700', color: Semantic.fgDefault, minWidth: 22, textAlign: 'right' },
  dateDow: { fontSize: 10, color: Semantic.fgSubtle, minWidth: 14 },
  weekend: { color: Semantic.statusDanger },
  dimText: { color: Semantic.fgPlaceholder },
  checkCircle: {
    width: 24, height: 24, borderRadius: 12,
    backgroundColor: Semantic.colorBrand,
    alignItems: 'center', justifyContent: 'center',
  },
  checkCount: { fontSize: 10, fontWeight: '800', color: '#fff' },
  rowTotal: { fontSize: 12, fontWeight: '700', color: Semantic.colorBrand },

  // 피드 카드
  photoCard: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, overflow: 'hidden', flexDirection: 'row' },
  photoThumb: { width: 100, height: 110, backgroundColor: '#1a2e22', overflow: 'hidden', flexShrink: 0 },
  photoThumbPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  photoContent: { flex: 1, padding: Spacing.s3 },
  videoCard: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, overflow: 'hidden' },
  typeChipRow: { paddingHorizontal: Spacing.s3, paddingTop: Spacing.s3, paddingBottom: Spacing.s2 },
  typeChip: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 4, borderRadius: Radius.pill },
  typeChipText: { fontSize: 12, fontWeight: '700', color: Semantic.colorBrand },
  thumbArea: { height: 164, backgroundColor: '#0c1510', alignItems: 'center', justifyContent: 'center' },
  playCircle: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: Spacing.s3 },
  cardTitle: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault },
  cardTime: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: Radius.pill, flexShrink: 0 },
  chipDone: { backgroundColor: Semantic.statusSuccessBg },
  chipPending: { backgroundColor: Semantic.statusCautionBg },
  chipDot: { width: 5, height: 5, borderRadius: 3 },
  chipText: { fontSize: 11, fontWeight: '700' },

  // 날짜 탭 모달
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: {
    backgroundColor: Semantic.bgSurface, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: Spacing.s5, paddingBottom: Spacing.s8, maxHeight: '70%' as any, gap: Spacing.s2,
  },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: Semantic.hairline, alignSelf: 'center', marginBottom: Spacing.s2 },
  modalTitle: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault, marginBottom: Spacing.s2 },
  modalRecord: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgSubtle, borderRadius: Radius.md, padding: Spacing.s3,
  },
  modalRecordIcon: { width: 40, height: 40, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  modalRecordTitle: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault },
  modalRecordTime: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },

  empty: { alignItems: 'center', justifyContent: 'center', paddingTop: 80, gap: Spacing.s4 },
  emptyTitle: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgMuted },
  emptySub: { fontSize: Typography.bodySize, color: Semantic.fgSubtle, textAlign: 'center', lineHeight: 24 },
});
