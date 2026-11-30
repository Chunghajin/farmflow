import { supabase } from './supabase';
import type { Barn, Notice, Notification } from './supabase';
import { DEMO_NO_LOCATION, isDemoEmail } from './demo-account';

// 공개 데모 계정은 위치를 저장하지 않는다. 화면에서도 위치를 묻지 않지만, 저장 함수에서 한 번 더 막는다(2026-11-30)
async function isDemoSession(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return isDemoEmail(data.session?.user.email);
}

// ─── 방역 기록 ────────────────────────────────────────────────
export type RecordFormData = {
  checklist_item?: string;
  barnName: string; barnAddress: string; barnFarmCode: string;
  barnKind: string; barnHeadCount: string;
  recDate: string; recTime: string;
  performer: string; verifier: string; notes: string;
  // 소독
  disinfectTarget: string; method: string; area: string;
  chemical: string; concentration: string; amount: string;
  // 차량
  vehicleNumber: string; vehicleType: string; vehicleOrg: string;
  disinfected: string; vehicleMethod: string; vehicleChemical: string; vehicleConcentration: string;
  certImageUrl?: string;
  // 접종
  vaccineKind: string; lotNumber: string; injectionMethod: string; injectionSite: string;
  // 점검
  inspectionResult: string; actionTaken: string; defects: string; improvements: string;
  // 건강 점검
  deadCount?: string; abnormalBehavior?: string; appetiteLoss?: string;
  fever?: string; cough?: string; diarrhea?: string;
  reportedToAuth?: string; healthNotes?: string;
  // 근로자 관리
  workerEntries?: string; workerDailyNotes?: string;
  // 교육 관리
  educationType?: string; educationDate?: string; educationTime?: string;
  attendees?: string; educatorName?: string; signedBy?: string; educationNotes?: string;
};

export type DbRecord = {
  id: string;
  user_id: string;
  barn_id: string | null;
  type: string;
  title: string;
  image_url: string | null;
  video_url: string | null;
  tx_hash: string | null;
  form_data: RecordFormData | null;
  lat: number | null;
  lon: number | null;
  created_at: string;
};

export async function fetchRecords(userId: string): Promise<DbRecord[]> {
  const { data, error } = await supabase
    .from('records')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function fetchRecord(id: string): Promise<DbRecord | null> {
  const { data } = await supabase
    .from('records')
    .select('*')
    .eq('id', id)
    .single();
  return data ?? null;
}

// formData를 주면 기록과 세부 정보(form_data)를 한 번의 insert로 저장한다(Codex 검수 #10, 2026-11-29).
// 예전에는 insert 뒤에 saveRecordFormData(update)를 따로 불러, 두 번째가 실패하면 세부 정보 없는 기록이 남았다.
export async function createRecord(
  userId: string,
  payload: Pick<DbRecord, 'barn_id' | 'type' | 'title' | 'image_url' | 'tx_hash' | 'lat' | 'lon'>,
  createdAt?: string,
  formData?: Partial<RecordFormData>,
): Promise<DbRecord> {
  if ((payload.lat != null || payload.lon != null) && await isDemoSession()) {
    payload = { ...payload, lat: null, lon: null };
  }
  const { data, error } = await supabase
    .from('records')
    .insert({
      user_id: userId, ...payload,
      ...(createdAt ? { created_at: createdAt } : {}),
      ...(formData ? { form_data: formData } : {}),
    })
    .select()
    .single();
  if (error) throw error;
  if (!data) throw new Error('기록이 저장되지 않았습니다.');
  return data;
}

// ─── 공지사항 ─────────────────────────────────────────────────
export async function fetchNotices(): Promise<Notice[]> {
  const { data, error } = await supabase
    .from('notices')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

// ─── 알림 ─────────────────────────────────────────────────────
export async function fetchNotifications(userId: string): Promise<Notification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function markRead(id: string): Promise<void> {
  await supabase.from('notifications').update({ read: true }).eq('id', id);
}

// ─── 축사 ─────────────────────────────────────────────────────
export async function fetchBarn(id: string): Promise<Barn | null> {
  const { data } = await supabase.from('barns').select('*').eq('id', id).single();
  return data ?? null;
}

export async function fetchBarnRecords(barnId: string, limit = 30): Promise<DbRecord[]> {
  let q = supabase
    .from('records')
    .select('*')
    .eq('barn_id', barnId)
    .order('created_at', { ascending: false });
  if (limit > 0) q = q.limit(limit);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

export async function fetchBarns(userId: string): Promise<Barn[]> {
  const { data, error } = await supabase
    .from('barns')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

// ─── 기록 타입 → UI 아이콘/색 매핑 ──────────────────────────
import type { Ionicons } from '@expo/vector-icons';

type Accent = 'forest' | 'info' | 'caution' | 'danger';

const TYPE_MAP: Record<string, { icon: keyof typeof Ionicons.glyphMap; accent: Accent }> = {
  소독: { icon: 'water',         accent: 'forest'  },
  차량: { icon: 'car',           accent: 'info'    },
  방문자: { icon: 'person',      accent: 'info'    },
  접종: { icon: 'medkit',        accent: 'forest'  },
  점검: { icon: 'alert-circle',  accent: 'caution' },
  긴급: { icon: 'warning',       accent: 'danger'  },
  건강: { icon: 'fitness',       accent: 'forest'  },
  근로자: { icon: 'people',      accent: 'info'    },
  교육: { icon: 'school',        accent: 'caution' },
  체크리스트: { icon: 'checkmark-circle', accent: 'forest' },
};

export function recordMeta(type: string) {
  return TYPE_MAP[type] ?? { icon: 'document-text' as const, accent: 'forest' as Accent };
}

// 이미 있는 기록의 세부 정보를 바꾼다(방역일지 양식 화면). 오류와 실제로 바뀐 행이 있는지 확인한다.
// RLS로 막히면 오류 없이 0행이 되므로, 바뀐 행이 없어도 실패로 본다(Codex 검수 #10).
// 새 기록은 createRecord의 formData로 한 번에 저장할 것.
export async function saveRecordFormData(id: string, formData: Partial<RecordFormData>): Promise<void> {
  const { data, error } = await supabase.from('records').update({ form_data: formData }).eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('세부 정보가 저장되지 않았습니다(기록을 찾지 못했거나 권한이 없음).');
}

export async function hasCctvCameras(userId: string): Promise<boolean> {
  const { count } = await supabase
    .from('cameras')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);
  return (count ?? 0) > 0;
}

// ─── 타임스탬프 해시 ─────────────────────────────────────────
export async function computeTxHash(id: string, createdAt: string, imageUrl: string | null): Promise<string> {
  const raw = `${id}|${createdAt}|${imageUrl ?? ''}`;
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function updateRecordLocation(id: string, lat: number, lon: number): Promise<void> {
  if (await isDemoSession()) throw new Error(DEMO_NO_LOCATION);
  await supabase.from('records').update({ lat, lon }).eq('id', id);
}

export async function stampTxHash(record: DbRecord): Promise<string> {
  const hash = await computeTxHash(record.id, record.created_at, record.image_url);
  await supabase.from('records').update({ tx_hash: hash }).eq('id', record.id);
  return hash;
}

// ─── 이미지 업로드 ───────────────────────────────────────────
// 저장소 경로("{userId}/{시각}.jpg")를 돌려준다. 버킷이 비공개라 공개 URL은 쓰지 않는다(Codex 검수 #1).
// 화면에 보여 줄 때는 src/lib/storage-image.ts의 서명 URL을 쓴다. 기록 확인 코드는 이 경로 문자열로 계산된다.
export async function uploadImage(uri: string, userId: string, base64?: string | null): Promise<string> {
  const fileName = `${userId}/${Date.now()}.jpg`;

  let payload: ArrayBuffer;
  if (base64) {
    // data URI 접두어 제거 (웹에서 "data:image/jpeg;base64," 형태로 올 수 있음)
    const clean = base64.replace(/^data:image\/\w+;base64,/, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    payload = bytes.buffer;
  } else {
    const res = await fetch(uri);
    payload = await res.arrayBuffer();
  }

  const { error } = await supabase.storage
    .from('quarantine-images')
    .upload(fileName, payload, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;

  return fileName;
}

// ─── 첨부 자료 (영수증·증빙) ──────────────────────────────────
export type DbAttachment = {
  id: string;
  record_id: string;
  user_id: string;
  url: string;
  label: string;
  created_at: string;
};

export async function fetchAttachments(recordId: string): Promise<DbAttachment[]> {
  const { data, error } = await supabase
    .from('attachments')
    .select('*')
    .eq('record_id', recordId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function addAttachment(
  recordId: string, userId: string, url: string, label = '영수증'
): Promise<DbAttachment> {
  const { data, error } = await supabase
    .from('attachments')
    .insert({ record_id: recordId, user_id: userId, url, label })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteAttachment(id: string): Promise<void> {
  await supabase.from('attachments').delete().eq('id', id);
}

// ─── 날짜 그루핑 ─────────────────────────────────────────────
export type RecordGroup = { day: string; items: DbRecord[] };

export function groupByDay(records: DbRecord[]): RecordGroup[] {
  const map = new Map<string, DbRecord[]>();
  for (const r of records) {
    const d = new Date(r.created_at);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    let key: string;
    if (d.toDateString() === today.toDateString()) {
      key = `오늘 · ${today.getMonth() + 1}월 ${today.getDate()}일`;
    } else if (d.toDateString() === yesterday.toDateString()) {
      key = `어제 · ${yesterday.getMonth() + 1}월 ${yesterday.getDate()}일`;
    } else {
      key = `${d.getMonth() + 1}월 ${d.getDate()}일`;
    }
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(r);
  }
  return Array.from(map.entries()).map(([day, items]) => ({ day, items }));
}
