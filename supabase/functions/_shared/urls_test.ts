// _shared/urls.ts 단위 테스트
//   deno test supabase/functions/_shared/urls_test.ts
import { isAllowedPushEndpoint, storageImageUrl } from './urls.ts';

const BASE = 'https://abc.supabase.co';
const UID = '11111111-2222-3333-4444-555555555555';
const ok = (c: boolean, msg: string) => { if (!c) throw new Error(msg); };

Deno.test('storageImageUrl: 우리 Storage 공개 객체만', () => {
  const good = `${BASE}/storage/v1/object/public/quarantine-images/${UID}/1.jpg`;
  ok(storageImageUrl(good, BASE) !== null, '우리 버킷 객체');
  ok(storageImageUrl(good, BASE, UID) !== null, '본인 폴더');
  for (const [bad, why] of [
    [`${BASE}/storage/v1/object/public/quarantine-images/${UID}/1.jpg`.replace('https', 'http'), 'http'],
    [`https://evil.example/storage/v1/object/public/quarantine-images/${UID}/1.jpg`, '다른 호스트'],
    [`https://abc.supabase.co.evil.example/storage/v1/object/public/quarantine-images/${UID}/1.jpg`, '접미사 속임'],
    [`https://user@abc.supabase.co/storage/v1/object/public/quarantine-images/${UID}/1.jpg`, '사용자 정보'],
    [`${BASE}/storage/v1/object/public/other-bucket/${UID}/1.jpg`, '다른 버킷'],
    [`${BASE}/storage/v1/object/public/quarantine-images/`, '버킷 루트'],
    [`${BASE}/rest/v1/records`, 'REST API'],
    [`http://169.254.169.254/latest/meta-data`, '메타데이터 주소'],
    ['not a url', '주소 아님'],
  ]) ok(storageImageUrl(bad, BASE) === null, `거절해야 함: ${why}`);
  const other = `${BASE}/storage/v1/object/public/quarantine-images/99999999-0000-0000-0000-000000000000/1.jpg`;
  ok(storageImageUrl(other, BASE, UID) === null, '남의 폴더');
  ok(storageImageUrl(123, BASE) === null, '문자열 아님');
  // URL 파서가 %2e%2e를 먼저 풀어 경로를 정규화하므로, 본인 폴더 밖으로 나가는 주소는 폴더 검사에서 걸린다
  ok(storageImageUrl(`${BASE}/storage/v1/object/public/quarantine-images/${UID}/%2e%2e/other/x.jpg`, BASE, UID) === null, '인코딩된 ..로 폴더 탈출');
  ok(storageImageUrl(`${BASE}/storage/v1/object/public/quarantine-images/${UID}/../../other-bucket/x.jpg`, BASE) === null, '..로 버킷 탈출');
});

Deno.test('isAllowedPushEndpoint: 알려진 푸시 서비스만', () => {
  for (const good of [
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
    'https://web.push.apple.com/QGx1',
  ]) ok(isAllowedPushEndpoint(good), `허용해야 함: ${good}`);
  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc',
    'https://fcm.googleapis.com.evil.example/x',
    'https://evilpush.apple.com/x',
    'https://localhost/x',
    'https://169.254.169.254/latest',
    'https://abc.supabase.co/functions/v1/send-push',
    '',
    null,
  ]) ok(!isAllowedPushEndpoint(bad), `거절해야 함: ${bad}`);
});
