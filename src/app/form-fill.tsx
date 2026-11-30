import { useEffect, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView,
  StyleSheet, ActivityIndicator, Alert, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { supabase } from '../lib/supabase';
import { fetchRecord, fetchBarn, saveRecordFormData, type DbRecord, type RecordFormData } from '../lib/db';
import { useAuth } from '../lib/auth';
import { analyzeImageForForm } from '../lib/ai';
import { Semantic, Typography, Spacing, Radius, Shadow, Size } from '../lib/theme';
import { PdfViewer } from '../components/common/PdfViewer';
import { AiMediaConsentModal, useAiMediaConsent } from '../components/common/AiMediaConsent';

// ─── 타입 ────────────────────────────────────────────────────────────────────

type FormKind = '소독실시 및 출입 기록부' | '소독실시 및 출입 기록부 (출입 차량)' | '주사(예방접종) 증명서' | '사육관리사항';

function getFormKind(type: string): { kind: string; formNo: string; law: string } {
  switch (type) {
    case '차량':  return { kind: '소독실시 및 출입 기록부 (출입 차량)', formNo: '별지 제6호', law: '가축전염병예방법 시행규칙 제20조 제9항' };
    case '접종':  return { kind: '주사(예방접종) 증명서',               formNo: '별지 제4호', law: '가축전염병예방법 제15조'               };
    case '점검':  return { kind: '사육관리사항',                        formNo: '별지 제7호', law: '가축전염병예방법 시행규칙 제20조'      };
    case '건강':  return { kind: '가축 건강 점검 기록',                 formNo: '내부 기록',  law: '가축전염병예방법 제11조'               };
    case '근로자': return { kind: '외국인 근로자 관리 기록',             formNo: '내부 기록',  law: '감염병 예방법'                        };
    case '교육':  return { kind: '방역 교육 기록',                      formNo: '내부 기록',  law: '가축전염병예방법 제17조'               };
    case '긴급':  return { kind: '긴급 방역 조치 기록',                 formNo: '내부 기록',  law: '가축전염병예방법 제11조'               };
    default:      return { kind: '소독실시 및 출입 기록부',              formNo: '별지 제6호', law: '가축전염병예방법 시행규칙 제20조 제9항' };
  }
}

const CUSTOM_TYPES = ['건강', '근로자', '교육', '긴급'];

const EMPTY_FORM: RecordFormData = {
  barnName: '', barnAddress: '', barnFarmCode: '', barnKind: '', barnHeadCount: '',
  recDate: '', recTime: '', performer: '', verifier: '', notes: '',
  disinfectTarget: '', method: '', area: '', chemical: '', concentration: '', amount: '',
  vehicleNumber: '', vehicleType: '', vehicleOrg: '', disinfected: '실시',
  vehicleMethod: '', vehicleChemical: '', vehicleConcentration: '',
  vaccineKind: '', lotNumber: '', injectionMethod: '', injectionSite: '',
  inspectionResult: '적합', actionTaken: '', defects: '', improvements: '',
};

// ─── 작은 컴포넌트 ─────────────────────────────────────────────────────────

function Field({
  label, value, onChange, placeholder = '', keyboardType = 'default', multiline = false,
}: {
  label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; keyboardType?: any; multiline?: boolean;
}) {
  return (
    <View style={styles.fieldRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={[styles.fieldInput, multiline && styles.fieldInputMulti]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={Semantic.fgPlaceholder}
        keyboardType={keyboardType}
        multiline={multiline}
        numberOfLines={multiline ? 3 : 1}
      />
    </View>
  );
}

function ChipSelect({
  label, options, value, onChange,
}: {
  label: string; options: string[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <View style={styles.fieldRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map(opt => (
          <TouchableOpacity
            key={opt}
            style={[styles.chip, value === opt && styles.chipActive]}
            onPress={() => onChange(opt)}
            activeOpacity={0.75}
          >
            <Text style={[styles.chipText, value === opt && styles.chipTextActive]}>{opt}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

// 저장값(yes/no)을 서식에 한글로 보여 준다(QA F, 2026-11-30). 증상은 정상/이상, 신고는 신고함/신고 안 함
const SYMPTOM_LABEL: Record<string, string> = { no: '정상', yes: '이상' };
const REPORT_LABEL: Record<string, string> = { yes: '신고함', no: '신고 안 함' };
const YESNO_LABEL: Record<string, string> = { yes: '예', no: '아니오' };
// 근로자 기록은 true/false로 저장된다(예전 화면에서는 빈칸으로 보였다)
const label = (map: Record<string, string>, v: unknown): string =>
  v === true ? map.yes : v === false ? map.no : typeof v === 'string' && v ? (map[v] ?? v) : '미입력';

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <View style={styles.fieldRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value || '—'}</Text>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={[styles.section, Shadow.sm]}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

// ─── PDF HTML 생성 ─────────────────────────────────────────────────────────

function f(val: string, placeholder = '') {
  const v = val || '';
  if (v) return `<input class="f pre" value="${v.replace(/"/g, '&quot;')}" style="width:100%" placeholder="${placeholder}" />`;
  return `<input class="f" value="" style="width:100%" placeholder="${placeholder}" />`;
}
function cb(val: string, opt: string) {
  return `<label style="margin-right:10px"><input type="checkbox" ${val === opt ? 'checked' : ''} style="margin-right:3px"/>${opt}</label>`;
}

function buildPdfHtml(record: DbRecord, d: RecordFormData): string {
  const { kind, formNo, law } = getFormKind(record.type);
  const issueDate = new Date().toLocaleDateString('ko-KR');
  const hashShort = record.tx_hash ? record.tx_hash.slice(0, 10) + '...' + record.tx_hash.slice(-8) : null;

  const headerRows = `
    <tr><td class="lbl">농장명</td><td>${f(d.barnName,'농장명')}</td><td class="lbl">농장 코드</td><td>${f(d.barnFarmCode,'예: 12-가나-0001')}</td></tr>
    <tr><td class="lbl">주소</td><td colspan="3">${f(d.barnAddress,'농장 주소')}</td></tr>
    <tr><td class="lbl">축종</td><td>${f(d.barnKind,'예: 한우')}</td><td class="lbl">사육 마릿수</td><td>${f(d.barnHeadCount,'마리')}</td></tr>`;

  const bodyRows = (() => {
    switch (kind) {
      case '소독실시 및 출입 기록부 (출입 차량)': return `
        <tr><td class="lbl">날짜</td><td>${f(d.recDate)}</td><td class="lbl">시각</td><td>${f(d.recTime)}</td></tr>
        <tr><td class="lbl">차량 번호</td><td colspan="3">${f(d.vehicleNumber,'예: 123가4567')}</td></tr>
        <tr><td class="lbl">차종</td><td>${f(d.vehicleType,'예: 화물차')}</td><td class="lbl">소속</td><td>${f(d.vehicleOrg,'업체명')}</td></tr>
        <tr><td class="lbl">방문 목적</td><td colspan="3">${f(d.disinfectTarget)}</td></tr>
        <tr><td class="lbl">소독 여부</td><td>${cb(d.disinfected,'실시')}${cb(d.disinfected,'미실시')}</td><td class="lbl">소독 방법</td><td>${f(d.vehicleMethod)}</td></tr>
        <tr><td class="lbl">소독 약품</td><td>${f(d.vehicleChemical)}</td><td class="lbl">약품 농도</td><td>${f(d.vehicleConcentration)}</td></tr>
        <tr><td class="lbl">소독 실시자</td><td>${f(d.performer)}</td><td class="lbl">확인자</td><td>${f(d.verifier)}</td></tr>`;
      case '주사(예방접종) 증명서': return `
        <tr><td class="lbl">접종 날짜</td><td>${f(d.recDate)}</td><td class="lbl">시각</td><td>${f(d.recTime)}</td></tr>
        <tr><td class="lbl">접종 항목</td><td colspan="3">${f(d.disinfectTarget)}</td></tr>
        <tr><td class="lbl">백신 종류</td><td>${f(d.vaccineKind)}</td><td class="lbl">로트번호</td><td>${f(d.lotNumber,'Lot No.')}</td></tr>
        <tr><td class="lbl">접종 방법</td><td>${f(d.injectionMethod,'근육/피하 등')}</td><td class="lbl">접종 부위</td><td>${f(d.injectionSite,'목/어깨 등')}</td></tr>
        <tr><td class="lbl">접종 수행자</td><td>${f(d.performer)}</td><td class="lbl">확인자(수의사)</td><td>${f(d.verifier)}</td></tr>`;
      case '사육관리사항': return `
        <tr><td class="lbl">점검 날짜</td><td>${f(d.recDate)}</td><td class="lbl">시각</td><td>${f(d.recTime)}</td></tr>
        <tr><td class="lbl">점검 항목</td><td colspan="3">${f(d.disinfectTarget)}</td></tr>
        <tr><td class="lbl">점검 결과</td><td>${cb(d.inspectionResult,'적합')}${cb(d.inspectionResult,'부적합')}</td><td class="lbl">조치 여부</td><td>${f(d.actionTaken)}</td></tr>
        <tr><td class="lbl">불량 사항</td><td colspan="3">${f(d.defects)}</td></tr>
        <tr><td class="lbl">개선 조치</td><td colspan="3">${f(d.improvements)}</td></tr>
        <tr><td class="lbl">점검자</td><td>${f(d.performer)}</td><td class="lbl">확인자</td><td>${f(d.verifier)}</td></tr>`;
      default: return `
        <tr><td class="lbl">소독 날짜</td><td>${f(d.recDate)}</td><td class="lbl">시각</td><td>${f(d.recTime)}</td></tr>
        <tr><td class="lbl">소독 대상</td><td colspan="3">${f(d.disinfectTarget)}</td></tr>
        <tr><td class="lbl">소독 방법</td><td>${['분무','훈증','침지','기타'].map(m=>cb(d.method,m)).join('')}</td><td class="lbl">소독 면적</td><td>${f(d.area,'㎡')}</td></tr>
        <tr><td class="lbl">사용 약품</td><td>${f(d.chemical)}</td><td class="lbl">사용 농도</td><td>${f(d.concentration,'예: 0.1%')}</td></tr>
        <tr><td class="lbl">소독 약품량</td><td>${f(d.amount,'예: 5L')}</td><td class="lbl">소독 마릿수</td><td>${f(d.barnHeadCount,'마리')}</td></tr>
        <tr><td class="lbl">소독 실시자</td><td>${f(d.performer)}</td><td class="lbl">확인자</td><td>${f(d.verifier)}</td></tr>
        ${d.notes ? `<tr><td class="lbl">기타 사항</td><td colspan="3">${f(d.notes)}</td></tr>` : ''}`;
    }
  })();

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1.0"/>
<style>
* { box-sizing:border-box; margin:0; padding:0; }
body { font-family:'Apple SD Gothic Neo','맑은 고딕',sans-serif; background:#f4f4f4; font-size:12px; word-break:keep-all; }
.print-bar { position:sticky; top:0; z-index:100; background:#0a2e16; color:#fff; padding:10px 16px; display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.print-btn { background:#fff; color:#0a2e16; border:none; border-radius:6px; padding:7px 16px; font-size:13px; font-weight:700; cursor:pointer; flex-shrink:0; }
.print-btn:hover { background:#e6f2eb; }
.legend { margin-left:auto; font-size:11px; display:flex; gap:6px; flex-wrap:wrap; }
.leg-pre { background:#d4f0dc; border-radius:3px; padding:1px 6px; color:#0a2e16; white-space:nowrap; }
.leg-e { background:#fff; border:1px solid #aaa; border-radius:3px; padding:1px 6px; color:#555; white-space:nowrap; }
@media print { .print-bar { display:none; } body { background:#fff; word-break:normal; } .page { margin:0; box-shadow:none; padding:20px 24px; } }
.page { background:#fff; max-width:800px; margin:16px auto; padding:20px 16px; box-shadow:0 2px 8px rgba(0,0,0,.1); }
.law-ref { font-size:10px; color:#555; text-align:right; margin-bottom:6px; }
.form-title { font-size:22px; font-weight:900; text-align:center; color:#0a2e16; margin-bottom:4px; }
.form-sub { font-size:10px; text-align:center; color:#666; margin-bottom:18px; }
.stamp { float:right; border:1px solid #ccc; width:72px; height:72px; margin-left:12px; display:flex; align-items:center; justify-content:center; font-size:10px; color:#aaa; text-align:center; border-radius:4px; }
table.form { width:100%; border-collapse:collapse; border:2px solid #0a2e16; margin-bottom:16px; clear:both; }
table.form td { padding:6px 8px; border:1px solid #ccc; font-size:12px; vertical-align:middle; }
table.form td.lbl { background:#f0f7f2; font-weight:700; color:#0a2e16; width:15%; white-space:nowrap; font-size:11px; }
input.f { border:none; border-bottom:1.5px solid #bbb; background:transparent; outline:none; font-size:12px; font-family:inherit; color:#111; width:100%; padding:2px 3px; }
input.f.pre { background:#d4f0dc; border-bottom-color:#4caf7a; border-radius:2px; }
@media print { input.f { border-bottom:1px solid #777; background:transparent !important; } input.f.pre { background:transparent !important; } }
.sec-head { background:#0a2e16; color:#fff; font-size:11px; font-weight:700; padding:4px 10px; margin-top:14px; }
.hash-area { border:1px solid #b8d4c2; border-top:none; padding:7px 10px; font-size:10px; background:#f8fcf9; margin-bottom:12px; }
.hash-val { font-family:monospace; color:#0a2e16; word-break:break-all; margin-top:2px; }
.sig-row { display:flex; gap:16px; margin:10px 0 18px; }
.sig-box { flex:1; border:1px solid #ccc; padding:8px 10px; min-height:60px; }
.sig-lbl { font-weight:700; color:#0a2e16; font-size:10px; margin-bottom:6px; }
.footer { border-top:1px solid #e0e0e0; padding-top:8px; margin-top:6px; font-size:9px; color:#888; text-align:center; line-height:1.7; }
</style></head><body>
<div class="print-bar">
  <button class="print-btn" onclick="window.print()">📄 인쇄 / PDF 저장</button>
  <span>빈 칸 수정 후 버튼을 눌러 저장하세요</span>
  <div class="legend"><span class="leg-pre">연두 = 앱 저장 데이터</span><span class="leg-e">흰색 = 추가 입력</span></div>
</div>
<div class="page">
  <div class="law-ref">${formNo} 서식 (${law} 관련)</div>
  <div class="form-title">${kind}</div>
  <div class="form-sub">가축전염병예방법에 의한 법정 방역 기록부 · FarmFlow 자동 생성</div>
  <div class="stamp">직인<br/>(농장주)</div>
  <table class="form">${headerRows}${bodyRows}</table>
  <div class="sec-head">기록 확인 코드 (SHA-256)</div>
  <div class="hash-area">
    <div>상태: <b>${record.tx_hash ? '저장됨' : '아직 없음'}</b></div>
    ${hashShort ? `<div class="hash-val">SHA-256: ${hashShort}</div>` : ''}
    <div>기록 ID·저장 시각·사진 주소로 계산한 값입니다. 사진 파일과 양식 내용은 계산에 들어가지 않으며, 외부 기관 인증이나 블록체인 기록이 아닙니다.</div>
    <div style="margin-top:2px;color:#555">발급: ${issueDate} · 기록 ID: ${record.id.slice(0,8).toUpperCase()}</div>
  </div>
  <div class="sec-head">확인 서명</div>
  <div class="sig-row">
    <div class="sig-box"><div class="sig-lbl">작성자 (농장주)</div><div style="margin-top:22px;text-align:right">서명: _______________</div></div>
    <div class="sig-box"><div class="sig-lbl">확인자 (담당 수의사 / 방역관)</div><div style="margin-top:22px;text-align:right">서명: _______________</div></div>
  </div>
  <div class="footer">본 문서는 FarmFlow 앱에서 자동 생성된 법정 방역 기록부입니다.<br/>${law}에 따라 작성되었으며, 최종 기재일로부터 1년간 보관 의무가 있습니다 (전자적 보관 포함, 시행규칙 제20조 제9항).</div>
</div></body></html>`;
}

// ─── 메인 화면 ─────────────────────────────────────────────────────────────

export default function FormFillScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { userName } = useAuth();

  const [record, setRecord] = useState<DbRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  // 사진 AI 분석은 안내 확인 뒤에만 보낸다(처음 한 번). 확인 전에는 분석 요청을 대기열에 둔다
  const consent = useAiMediaConsent();
  const [pendingAi, setPendingAi] = useState<{ imageUrl: string; barn?: { kind?: string; headCount?: string } } | null>(null);
  const [saving, setSaving] = useState(false);
  const [pdfHtml, setPdfHtml] = useState<string | null>(null);
  const [form, setForm] = useState<RecordFormData>(EMPTY_FORM);

  const set = (key: keyof RecordFormData) => (val: string) =>
    setForm(prev => ({ ...prev, [key]: val }));

  useEffect(() => {
    if (!id) return;
    (async () => {
      const rec = await fetchRecord(id);
      if (!rec) { setLoading(false); return; }
      setRecord(rec);

      const recDate = new Date(rec.created_at).toLocaleDateString('ko-KR');
      const recTime = new Date(rec.created_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });

      // 저장된 form_data 있으면 그대로 사용
      if (rec.form_data) {
        setForm({ ...EMPTY_FORM, ...rec.form_data, recDate, recTime });
        setLoading(false);
        return;
      }

      // 없으면 barn + AI 분석으로 초기화
      const barn = rec.barn_id ? await fetchBarn(rec.barn_id) : null;
      const base: RecordFormData = {
        ...EMPTY_FORM,
        barnName:      barn?.name       ?? '',
        barnAddress:   barn?.address    ?? '',
        barnFarmCode:  barn?.farm_code  ?? '',
        barnKind:      barn?.kind       ?? '',
        barnHeadCount: barn?.head_count ? String(barn.head_count) : '',
        recDate, recTime,
        disinfectTarget: rec.title,
        performer: userName ?? '',
      };
      setForm(base);
      setLoading(false);

      // AI 분석 (이미지 있을 때만, 안내 확인 뒤 아래 effect에서 보낸다)
      if (rec.image_url) {
        setPendingAi({
          imageUrl: rec.image_url,
          barn: barn ? { kind: barn.kind ?? undefined, headCount: barn.head_count ? String(barn.head_count) : undefined } : undefined,
        });
      }
    })();
  }, [id, userName]);

  useEffect(() => {
    if (!pendingAi || !consent.ready || !consent.consented) return;
    const { imageUrl, barn } = pendingAi;
    setPendingAi(null);
    setAiLoading(true);
    analyzeImageForForm(imageUrl, barn)
      .then(ai => setForm(prev => ({
        ...prev,
        method:   prev.method   || ai.method,
        chemical: prev.chemical || ai.chemical,
        area:     prev.area     || ai.area,
        notes:    prev.notes    || ai.notes,
      })))
      .catch(() => {})
      .finally(() => setAiLoading(false));
  }, [pendingAi, consent.ready, consent.consented]);

  // 오류와 실제로 바뀐 행이 있는지 확인한다(saveRecordFormData, #10). 웹에서는 Alert가 뜨지 않아 화면에도 결과를 표시한다
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const handleSave = async () => {
    if (!record) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      await saveRecordFormData(record.id, form);
      setSaveMsg({ ok: true, text: '양식 내용이 저장되었습니다.' });
      Alert.alert('저장 완료', '양식 내용이 저장되었습니다.');
    } catch (e: any) {
      setSaveMsg({ ok: false, text: `저장하지 못했어요: ${e?.message ?? '알 수 없는 오류'}` });
      Alert.alert('저장 실패', e?.message ?? '알 수 없는 오류');
    } finally {
      setSaving(false);
    }
  };

  const handleExportPdf = () => {
    if (!record) return;
    const html = buildPdfHtml(record, form);
    if (Platform.OS === 'web') { setPdfHtml(html); return; }
    Alert.alert('안내', '웹 브라우저에서 PDF 내보내기를 이용해 주세요.');
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <Header title="법정 양식 작성" onBack={() => router.back()} />
        <View style={styles.center}><ActivityIndicator size="large" color={Semantic.colorBrand} /></View>
      </SafeAreaView>
    );
  }

  if (!record) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <Header title="법정 양식 작성" onBack={() => router.back()} />
        <View style={styles.center}><Text style={styles.notFound}>기록을 찾을 수 없습니다.</Text></View>
      </SafeAreaView>
    );
  }

  const { kind, formNo } = getFormKind(record.type);

  return (
    <>
    <SafeAreaView style={styles.root} edges={['top']}>
      <Header
        title={kind}
        sub={formNo}
        onBack={() => router.back()}
        right={
          aiLoading ? (
            <View style={styles.aiBadge}>
              <ActivityIndicator size="small" color={Semantic.colorBrand} />
              <Text style={styles.aiText}>AI 분석 중</Text>
            </View>
          ) : null
        }
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

        {/* 농장 기본 정보 */}
        <Section title="농장 기본 정보">
          <Field label="농장명"     value={form.barnName}      onChange={set('barnName')}      placeholder="농장 이름" />
          <Field label="주소"       value={form.barnAddress}   onChange={set('barnAddress')}   placeholder="예: 경기도 안성시 일죽면 123" />
          <Field label="농장 코드"  value={form.barnFarmCode}  onChange={set('barnFarmCode')}  placeholder="예: 12-가나-0001" />
          <Field label="축종"       value={form.barnKind}      onChange={set('barnKind')}      placeholder="예: 한우, 돼지" />
          <Field label="사육 마릿수" value={form.barnHeadCount} onChange={set('barnHeadCount')} placeholder="마리" keyboardType="number-pad" />
        </Section>

        {/* 기록 유형별 필드 */}
        {record.type === '건강' ? (
          <Section title="가축 건강 점검">
            <InfoRow label="점검 날짜"  value={form.recDate} />
            <InfoRow label="시각"       value={form.recTime} />
            <InfoRow label="폐사 마릿수" value={form.deadCount ? `${form.deadCount}마리` : '없음'} />
            <InfoRow label="이상 행동"  value={label(SYMPTOM_LABEL, form.abnormalBehavior)} />
            <InfoRow label="식욕 저하"  value={label(SYMPTOM_LABEL, form.appetiteLoss)} />
            <InfoRow label="발열"       value={label(SYMPTOM_LABEL, form.fever)} />
            <InfoRow label="기침"       value={label(SYMPTOM_LABEL, form.cough)} />
            <InfoRow label="설사"       value={label(SYMPTOM_LABEL, form.diarrhea)} />
            <InfoRow label="당국 신고"  value={label(REPORT_LABEL, form.reportedToAuth)} />
            <InfoRow label="특이사항"   value={form.healthNotes} />
          </Section>
        ) : record.type === '근로자' ? (() => {
          let entries: { name?: string; entered?: unknown; educated?: unknown; compliant?: unknown }[] = [];
          try { entries = JSON.parse(form.workerEntries ?? '[]'); } catch {}
          return (
            <Section title="외국인 근로자 일일 확인">
              <InfoRow label="기록 날짜" value={form.recDate} />
              {entries.map((e, i) => (
                <View key={i} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: Semantic.hairline }}>
                  <Text style={[styles.fieldLabel, { width: '100%', marginBottom: 4 }]}>{e.name ?? `근로자 ${i + 1}`}</Text>
                  <InfoRow label="입장 여부"        value={label(YESNO_LABEL, e.entered)} />
                  <InfoRow label="교육 이수"        value={label(YESNO_LABEL, e.educated)} />
                  <InfoRow label="방역수칙 준수"    value={label(YESNO_LABEL, e.compliant)} />
                </View>
              ))}
              {entries.length === 0 && <InfoRow label="근로자" value="기록 없음" />}
              <InfoRow label="메모" value={form.workerDailyNotes} />
            </Section>
          );
        })() : record.type === '교육' ? (
          <Section title="방역 교육 내용">
            <InfoRow label="교육 날짜"  value={form.educationDate || form.recDate} />
            <InfoRow label="교육 시간"  value={form.educationTime} />
            <InfoRow label="교육 종류"  value={form.educationType} />
            <InfoRow label="강사"       value={form.educatorName} />
            <InfoRow label="출석자"     value={form.attendees} />
            <InfoRow label="서명자"     value={form.signedBy} />
            <InfoRow label="교육 내용"  value={form.educationNotes} />
          </Section>
        ) : record.type === '긴급' ? (
          <Section title="긴급 방역 조치">
            <Field label="발생 날짜"  value={form.recDate}         onChange={set('recDate')} />
            <Field label="시각"       value={form.recTime}         onChange={set('recTime')} />
            <Field label="발생 내용"  value={form.disinfectTarget} onChange={set('disinfectTarget')} placeholder="긴급 상황 내용" multiline />
            <Field label="조치 사항"  value={form.actionTaken}     onChange={set('actionTaken')}     placeholder="취한 조치 내용" multiline />
            <Field label="담당자"     value={form.performer}       onChange={set('performer')}       placeholder="성명" />
            <Field label="특이사항"   value={form.notes}           onChange={set('notes')}           placeholder="추가 사항" multiline />
          </Section>
        ) : record.type === '차량' ? (
          <Section title="차량 출입 내용">
            <Field label="날짜"     value={form.recDate}               onChange={set('recDate')} />
            <Field label="시각"     value={form.recTime}               onChange={set('recTime')} />
            <Field label="차량 번호" value={form.vehicleNumber}         onChange={set('vehicleNumber')}         placeholder="예: 123가4567" />
            <Field label="차종"     value={form.vehicleType}           onChange={set('vehicleType')}           placeholder="예: 화물차" />
            <Field label="소속"     value={form.vehicleOrg}            onChange={set('vehicleOrg')}            placeholder="업체·기관명" />
            <Field label="방문 목적" value={form.disinfectTarget}       onChange={set('disinfectTarget')} />
            <ChipSelect label="소독 여부" options={['실시', '미실시']}   value={form.disinfected}               onChange={set('disinfected')} />
            <Field label="소독 방법" value={form.vehicleMethod}         onChange={set('vehicleMethod')}         placeholder="분무/침지 등" />
            <Field label="소독 약품" value={form.vehicleChemical}       onChange={set('vehicleChemical')}       placeholder="약품명" />
            <Field label="약품 농도" value={form.vehicleConcentration}  onChange={set('vehicleConcentration')}  placeholder="예: 0.1%" />
          </Section>
        ) : record.type === '접종' ? (
          <Section title="예방 접종 내용">
            <Field label="접종 날짜" value={form.recDate}        onChange={set('recDate')} />
            <Field label="시각"      value={form.recTime}        onChange={set('recTime')} />
            <Field label="접종 항목" value={form.disinfectTarget} onChange={set('disinfectTarget')} />
            <Field label="백신 종류" value={form.vaccineKind}    onChange={set('vaccineKind')}    placeholder="백신명" />
            <Field label="로트번호"  value={form.lotNumber}      onChange={set('lotNumber')}      placeholder="Lot No." />
            <Field label="접종 방법" value={form.injectionMethod} onChange={set('injectionMethod')} placeholder="근육/피하 등" />
            <Field label="접종 부위" value={form.injectionSite}  onChange={set('injectionSite')}  placeholder="목/어깨 등" />
          </Section>
        ) : record.type === '점검' ? (
          <Section title="방역 점검 내용">
            <Field label="점검 날짜" value={form.recDate}         onChange={set('recDate')} />
            <Field label="시각"      value={form.recTime}         onChange={set('recTime')} />
            <Field label="점검 항목" value={form.disinfectTarget} onChange={set('disinfectTarget')} />
            <ChipSelect label="점검 결과" options={['적합', '부적합']} value={form.inspectionResult} onChange={set('inspectionResult')} />
            <Field label="조치 여부" value={form.actionTaken}  onChange={set('actionTaken')}  placeholder="즉시/예정 등" />
            <Field label="불량 사항" value={form.defects}       onChange={set('defects')}       placeholder="발견된 불량 내용" multiline />
            <Field label="개선 조치" value={form.improvements}  onChange={set('improvements')}  placeholder="취한 조치 내용" multiline />
          </Section>
        ) : (
          <Section title="소독 내용">
            <Field label="소독 날짜" value={form.recDate}         onChange={set('recDate')} />
            <Field label="시각"      value={form.recTime}         onChange={set('recTime')} />
            <Field label="소독 대상" value={form.disinfectTarget} onChange={set('disinfectTarget')} />
            <ChipSelect label="소독 방법" options={['분무', '훈증', '침지', '기타']} value={form.method} onChange={set('method')} />
            <Field label="소독 면적" value={form.area}        onChange={set('area')}        placeholder="㎡" />
            <Field label="사용 약품" value={form.chemical}    onChange={set('chemical')}    placeholder="약품명" />
            <Field label="사용 농도" value={form.concentration} onChange={set('concentration')} placeholder="예: 0.1%" />
            <Field label="소독 약품량" value={form.amount}    onChange={set('amount')}      placeholder="예: 5L" />
            <Field label="소독 마릿수" value={form.barnHeadCount} onChange={set('barnHeadCount')} placeholder="마리" keyboardType="number-pad" />
          </Section>
        )}

        {/* 확인 (법정 서식 타입만) */}
        {!CUSTOM_TYPES.includes(record.type) && (
          <Section title="확인">
            <Field label={record.type === '접종' ? '접종 수행자' : record.type === '점검' ? '점검자' : '소독 실시자'}
                   value={form.performer} onChange={set('performer')} placeholder="성명" />
            <Field label={record.type === '접종' ? '확인자(수의사)' : '확인자'}
                   value={form.verifier} onChange={set('verifier')} placeholder="성명" />
            <Field label="기타 사항" value={form.notes} onChange={set('notes')} placeholder="추가 관찰사항" multiline />
          </Section>
        )}

        {/* 저장 결과 (웹에서는 Alert가 뜨지 않아 화면에 표시) */}
        {saveMsg && (
          <Text style={{ fontSize: 13, fontWeight: '600', color: saveMsg.ok ? Semantic.statusSuccess : Semantic.statusDanger }}
                accessibilityRole="alert">
            {saveMsg.text}
          </Text>
        )}

        {/* 버튼 */}
        <View style={styles.btnRow}>
          <TouchableOpacity
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.85}
          >
            {saving
              ? <ActivityIndicator color={Semantic.fgOnBrand} size="small" />
              : <Ionicons name="save-outline" size={20} color={Semantic.fgOnBrand} />
            }
            <Text style={styles.saveBtnText}>{saving ? '저장 중...' : '앱에 저장'}</Text>
          </TouchableOpacity>

          {!['건강', '근로자', '교육'].includes(record.type) && (
            <TouchableOpacity
              style={styles.pdfBtn}
              onPress={handleExportPdf}
              activeOpacity={0.85}
            >
              <Ionicons name="document-text-outline" size={20} color={Semantic.colorGov} />
              <Text style={styles.pdfBtnText}>PDF 내보내기</Text>
            </TouchableOpacity>
          )}
        </View>

      </ScrollView>
    </SafeAreaView>
    {pdfHtml && <PdfViewer html={pdfHtml} onClose={() => setPdfHtml(null)} />}
    <AiMediaConsentModal
      visible={!!pendingAi && consent.ready && !consent.consented}
      onConfirm={consent.confirm}
      onCancel={() => setPendingAi(null)}
      cancelLabel="AI 없이 직접 쓰기"
    />
    </>
  );
}

// ─── 헤더 컴포넌트 ─────────────────────────────────────────────────────────

function Header({ title, sub, onBack, right }: {
  title: string; sub?: string; onBack: () => void; right?: React.ReactNode;
}) {
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={onBack} style={styles.backBtn}>
        <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={styles.headerSub}>{sub} 서식</Text> : null}
      </View>
      <View style={{ width: 48, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

// ─── 스타일 ────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  notFound: { fontSize: Typography.bodySize, color: Semantic.fgSubtle },

  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.s2,
    paddingVertical: Spacing.s3,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline, backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault, letterSpacing: -0.3 },
  headerSub: { fontSize: 11, color: Semantic.fgSubtle, marginTop: 1 },

  aiBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: Semantic.colorBrandSoft, borderRadius: Radius.pill, paddingHorizontal: 8, paddingVertical: 4 },
  aiText: { fontSize: 11, fontWeight: '600', color: Semantic.colorBrand },

  content: { padding: Spacing.s4, paddingBottom: 120, gap: Spacing.s4 },

  section: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, overflow: 'hidden' },
  sectionHead: { backgroundColor: Semantic.colorBrand, paddingHorizontal: Spacing.s4, paddingVertical: 8 },
  sectionTitle: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgOnBrand, letterSpacing: 0.3 },
  sectionBody: { padding: Spacing.s4, gap: 2 },

  fieldRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
  },
  fieldLabel: { width: 90, fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgSubtle, flexShrink: 0 },
  fieldInput: {
    flex: 1, fontSize: Typography.bodySize, color: Semantic.fgDefault,
    borderBottomWidth: 1.5, borderBottomColor: Semantic.borderDefault,
    paddingVertical: 4, paddingHorizontal: 4,
  },
  fieldInputMulti: { height: 64, textAlignVertical: 'top' },
  infoValue: { flex: 1, fontSize: Typography.bodySize, color: Semantic.fgDefault, fontWeight: '500' },

  chipRow: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.pill,
    borderWidth: 1.5, borderColor: Semantic.hairline, backgroundColor: Semantic.bgSubtle,
  },
  chipActive: { backgroundColor: Semantic.colorBrand, borderColor: Semantic.colorBrand },
  chipText: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgMuted },
  chipTextActive: { color: Semantic.fgOnBrand },

  btnRow: { flexDirection: 'row', gap: 12, marginTop: Spacing.s2 },
  saveBtn: {
    flex: 1, height: 56, borderRadius: Radius.sm, backgroundColor: Semantic.colorBrand,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  saveBtnText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgOnBrand },
  pdfBtn: {
    flex: 1, height: 56, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorGovSoft,
    borderWidth: 1.5, borderColor: Semantic.colorGov + '44',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  pdfBtnText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.colorGov },
});
