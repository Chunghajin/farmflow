// _shared/urls.ts 단위 테스트
//   deno test supabase/functions/_shared/urls_test.ts
import { isAllowedPushEndpoint, storageImagePath } from './urls.ts';

const BASE = 'https://abc.supabase.co';
const UID = '11111111-2222-3333-4444-555555555555';
const ok = (c: boolean, msg: string) => { if (!c) throw new Error(msg); };

Deno.test('storageImagePath: 저장소 경로와 예전 공개 URL 모두 본인 폴더 경로로', () => {
  const path = `${UID}/1.jpg`;
  ok(storageImagePath(path, BASE, UID) === path, '새 형식(저장소 경로)');
  ok(storageImagePath(`${BASE}/storage/v1/object/public/quarantine-images/${path}`, BASE, UID) === path, '예전 공개 URL');
  ok(storageImagePath(`${BASE}/storage/v1/object/sign/quarantine-images/${path}?token=abc`, BASE, UID) === path, '서명 URL');
  ok(storageImagePath(`${BASE}/storage/v1/object/public/quarantine-images/${encodeURIComponent(UID)}/%ED%95%9C.jpg`, BASE, UID) === `${UID}/한.jpg`, '인코딩된 이름');
  for (const [bad, why] of [
    [`99999999-0000-0000-0000-000000000000/1.jpg`, '남의 폴더(경로)'],
    [`${BASE}/storage/v1/object/public/quarantine-images/99999999-0000-0000-0000-000000000000/1.jpg`, '남의 폴더(URL)'],
    [`${UID}/../other/x.jpg`, '..로 폴더 탈출(경로)'],
    [`${UID}//x.jpg`, '빈 경로 조각'],
    [`/${UID}/x.jpg`, '절대 경로'],
    [`${UID}`, '폴더만'],
    [`${BASE}/storage/v1/object/public/quarantine-images/${UID}/1.jpg`.replace('https', 'http'), 'http'],
    [`https://evil.example/storage/v1/object/public/quarantine-images/${UID}/1.jpg`, '다른 호스트'],
    [`https://abc.supabase.co.evil.example/storage/v1/object/public/quarantine-images/${UID}/1.jpg`, '접미사 속임'],
    [`https://user@abc.supabase.co/storage/v1/object/public/quarantine-images/${UID}/1.jpg`, '사용자 정보'],
    [`${BASE}/storage/v1/object/public/other-bucket/${UID}/1.jpg`, '다른 버킷'],
    [`${BASE}/rest/v1/records`, 'REST API'],
    [`http://169.254.169.254/latest/meta-data`, '메타데이터 주소'],
    [`file:///etc/passwd`, '다른 스킴'],
    ['', '빈 값'],
  ]) ok(storageImagePath(bad, BASE, UID) === null, `거절해야 함: ${why}`);
  ok(storageImagePath(123, BASE, UID) === null, '문자열 아님');
  // URL 파서가 %2e%2e를 먼저 풀어 경로를 정규화하므로, 본인 폴더 밖으로 나가는 주소는 폴더 검사에서 걸린다
  ok(storageImagePath(`${BASE}/storage/v1/object/public/quarantine-images/${UID}/%2e%2e/other/x.jpg`, BASE, UID) === null, '인코딩된 ..로 폴더 탈출');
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
