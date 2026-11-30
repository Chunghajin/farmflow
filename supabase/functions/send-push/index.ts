import { adminClient, isSecretKey } from '../_shared/auth.ts';
import { KST_OFFSET_MIN, periodStarts } from '../_shared/checklist.ts';
import { isAllowedPushEndpoint } from '../_shared/urls.ts';

const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')!;
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')!;
const VAPID_SUBJECT = 'mailto:ethajin1203@yonsei.ac.kr';

// ─── VAPID JWT (ES256) ──────────────────────────────────────────────────────

function b64urlToBytes(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const b64 = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

function bytesToB64url(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function makeVapidJwt(audience: string): Promise<string> {
  const header = { typ: 'JWT', alg: 'ES256' };
  const now = Math.floor(Date.now() / 1000);
  const payload = { aud: audience, exp: now + 12 * 3600, sub: VAPID_SUBJECT };

  const enc = new TextEncoder();
  const h = bytesToB64url(enc.encode(JSON.stringify(header)));
  const p = bytesToB64url(enc.encode(JSON.stringify(payload)));
  const unsigned = `${h}.${p}`;

  // Import private key
  const privBytes = b64urlToBytes(VAPID_PRIVATE_KEY);
  const privKey = await crypto.subtle.importKey(
    'pkcs8',
    // wrap in PKCS8 structure if raw 32 bytes, otherwise use as-is
    privBytes.length === 32 ? wrapRawEcPrivKey(privBytes) : privBytes.buffer,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privKey,
    enc.encode(unsigned)
  );
  return `${unsigned}.${bytesToB64url(sig)}`;
}

function wrapRawEcPrivKey(raw: Uint8Array): ArrayBuffer {
  // PKCS8 wrapper for P-256 raw private key (32 bytes)
  const prefix = new Uint8Array([
    0x30, 0x41, 0x02, 0x01, 0x00, 0x30, 0x13, 0x06,
    0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
    0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03,
    0x01, 0x07, 0x04, 0x27, 0x30, 0x25, 0x02, 0x01,
    0x01, 0x04, 0x20,
  ]);
  const out = new Uint8Array(prefix.length + 32);
  out.set(prefix);
  out.set(raw, prefix.length);
  return out.buffer;
}

// ─── 페이로드 암호화 (RFC 8291 + RFC 8188) ─────────────────────────────────

async function encryptPayload(
  sub: { endpoint: string; p256dh: string; auth: string },
  plaintext: string
): Promise<{ ciphertext: ArrayBuffer; salt: Uint8Array; serverPublicKey: Uint8Array }> {
  const enc = new TextEncoder();
  const plain = enc.encode(plaintext);

  // Receiver public key
  const receiverPub = b64urlToBytes(sub.p256dh);
  const authSecret = b64urlToBytes(sub.auth);

  // Generate sender EC key pair
  const senderKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey', 'deriveBits']
  );
  const senderPubRaw = new Uint8Array(
    await crypto.subtle.exportKey('raw', senderKeyPair.publicKey)
  );

  // Import receiver key
  const receiverKey = await crypto.subtle.importKey(
    'raw', receiverPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []
  );

  // ECDH shared secret
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: receiverKey }, senderKeyPair.privateKey, 256
  );

  // PRK_key = HMAC-SHA256(auth_secret, ecdh_secret)
  const authKey = await crypto.subtle.importKey('raw', authSecret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const prkKey = new Uint8Array(await crypto.subtle.sign('HMAC', authKey, sharedBits));

  // key_info = "WebPush: info\x00" || receiver_pub || sender_pub
  const keyInfo = concat(enc.encode('WebPush: info\x00'), receiverPub, senderPubRaw);
  const ikmKey = await crypto.subtle.importKey('raw', prkKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const ikm = new Uint8Array(await crypto.subtle.sign('HMAC', ikmKey, concat(keyInfo, new Uint8Array([1]))));

  // Salt
  const salt = crypto.getRandomValues(new Uint8Array(16));

  // PRK = HMAC-SHA256(salt, ikm)
  const saltKey = await crypto.subtle.importKey('raw', salt, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const prk = new Uint8Array(await crypto.subtle.sign('HMAC', saltKey, ikm));

  // cek_info = "Content-Encoding: aes128gcm\x00"
  const cekInfo = enc.encode('Content-Encoding: aes128gcm\x00');
  const prkCek = await crypto.subtle.importKey('raw', prk, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const cek = new Uint8Array(await crypto.subtle.sign('HMAC', prkCek, concat(cekInfo, new Uint8Array([1])))).slice(0, 16);

  // nonce_info = "Content-Encoding: nonce\x00"
  const nonceInfo = enc.encode('Content-Encoding: nonce\x00');
  const prkNonce = await crypto.subtle.importKey('raw', prk, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const nonce = new Uint8Array(await crypto.subtle.sign('HMAC', prkNonce, concat(nonceInfo, new Uint8Array([1])))).slice(0, 12);

  // Encrypt: AES-128-GCM, padding delimiter = 0x02
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const paddedPlain = concat(plain, new Uint8Array([0x02])); // minimal padding (delimiter only)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, paddedPlain);

  return { ciphertext, salt, serverPublicKey: senderPubRaw };
}

function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) { out.set(a, offset); offset += a.length; }
  return out;
}

// ─── Push 발송 ─────────────────────────────────────────────────────────────

async function sendWebPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: { title: string; body: string; route?: string; tag?: string }
): Promise<{ ok: boolean; status?: number; expired?: boolean }> {
  const { ciphertext, salt, serverPublicKey } = await encryptPayload(sub, JSON.stringify(payload));

  // Build aes128gcm body: salt(16) + rs(4, big-endian) + keyid_len(1) + keyid + ciphertext
  const rs = new ArrayBuffer(4);
  new DataView(rs).setUint32(0, 4096, false);
  const keyidLen = new Uint8Array([serverPublicKey.length]);
  const body = concat(salt, new Uint8Array(rs), keyidLen, serverPublicKey, new Uint8Array(ciphertext));

  // VAPID
  const origin = new URL(sub.endpoint).origin;
  const jwt = await makeVapidJwt(origin);
  const vapidPublicRaw = bytesToB64url(b64urlToBytes(VAPID_PUBLIC_KEY));

  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      'TTL': '86400',
      'Authorization': `vapid t=${jwt},k=${vapidPublicRaw}`,
    },
    body,
  });

  return { ok: res.ok, status: res.status, expired: res.status === 410 };
}

// ─── 메인 핸들러 ────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*' } });
  }

  // 인증: 이 프로젝트의 secret 키(sb_secret_..., 또는 legacy service_role)와 정확히 같을 때만 허용.
  // apikey 헤더(새 키 권장 방식)나 Authorization: Bearer 어느 쪽으로 와도 된다.
  // 함수 안에서 키를 직접 비교하므로 게이트웨이의 verify_jwt 설정과 상관없이 안전하다.
  // (예전에는 JWT payload의 role만 읽고 서명 검증은 게이트웨이에 맡겼다. secret 키는 JWT가 아니라서 통과하지 못했다)
  const apikey = req.headers.get('apikey') ?? '';
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!isSecretKey(apikey) && !isSecretKey(bearer)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabase = adminClient();
  // "오늘"은 한국 날짜 기준 [00:00 KST, 다음 날 00:00 KST). 체크리스트·consultant-rag와 같은 계산.
  // (예전에는 UTC 날짜를 써서 10:00 KST 실행 시 00:00~08:59 KST 기록이 빠졌다)
  const { day, nextDay } = periodStarts(new Date(), KST_OFFSET_MIN);
  const todayStartIso = new Date(day).toISOString();
  const tomorrowStartIso = new Date(nextDay).toISOString();

  // 모든 구독 가져오기
  const { data: subs } = await supabase.from('push_subscriptions').select('*');
  if (!subs || subs.length === 0) {
    return new Response(JSON.stringify({ sent: 0, message: 'no subscriptions' }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let sent = 0;
  const errors: string[] = [];

  for (const sub of subs) {
    // 알려진 Web Push 서비스 주소만 보낸다 (register-push 검사 이전에 저장된 구독도 여기서 거른다, Codex 검수 #2)
    if (!isAllowedPushEndpoint(sub.endpoint)) {
      console.error(`[send-push] 허용 목록 밖 구독 건너뜀: id=${sub.id} host=${(() => { try { return new URL(sub.endpoint).hostname; } catch { return '?'; } })()}`);
      errors.push(`skipped subscription ${sub.id}: endpoint not allowed`);
      continue;
    }
    // 오늘(KST) 기록 조회
    const { data: records } = await supabase
      .from('records')
      .select('type')
      .eq('user_id', sub.user_id)
      .gte('created_at', todayStartIso)
      .lt('created_at', tomorrowStartIso);

    const types = new Set((records ?? []).map((r: { type: string }) => r.type));
    const nudges = [];

    if (!types.has('소독')) {
      nudges.push({
        title: '📋 오늘 소독기록 미작성',
        // 감액 사유는 기록 누락이 아니라 소독 미실시(별표 2 제2호파목)다. 기록은 실시를 보여 주는 근거(QA 5, 2026-11-30)
        body: '오늘 소독 기록이 없어요. 소독을 하지 않으면 보상금이 감액될 수 있어요. 소독했다면 기록으로 남겨 두세요.',
        route: '/(tabs)/records',
        tag: 'disinfect',
      });
    }
    // '차량없음'(오늘 차량 출입 없음) 기록도 차량 기록으로 인정한다 (앱 notification-engine과 같은 기준, Codex 검수 #9)
    if (!types.has('차량') && !types.has('차량없음')) {
      nudges.push({
        title: '🚛 오늘 차량 기록 없음',
        body: '사료차·분뇨차 등 출입 차량 기록을 남겨 주세요.',
        route: '/(tabs)/records',
        tag: 'vehicle',
      });
    }

    for (const nudge of nudges) {
      try {
        const result = await sendWebPush(sub, nudge);
        if (result.expired) {
          await supabase.from('push_subscriptions').delete().eq('id', sub.id);
        } else if (result.ok) {
          sent++;
        }
      } catch (e: unknown) {
        errors.push(String(e));
      }
    }
  }

  return new Response(JSON.stringify({ sent, errors }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
