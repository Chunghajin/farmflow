import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

const GEMINI_KEY = process.env.EXPO_PUBLIC_GEMINI_KEY!;
const MODEL = 'gemini-2.5-flash';

let _recording: Audio.Recording | null = null;

export async function startRecording(): Promise<void> {
  // 이전 녹음 객체가 남아 있으면 먼저 정리
  if (_recording) {
    try { await _recording.stopAndUnloadAsync(); } catch {}
    _recording = null;
  }

  const { granted } = await Audio.requestPermissionsAsync();
  if (!granted) throw new Error('마이크 권한이 필요합니다.');

  await Audio.setAudioModeAsync({
    allowsRecordingIOS: true,
    playsInSilentModeIOS: true,
  });

  const { recording } = await Audio.Recording.createAsync(
    Audio.RecordingOptionsPresets.HIGH_QUALITY
  );
  _recording = recording;
}

export async function stopAndTranscribe(): Promise<string> {
  if (!_recording) throw new Error('녹음 중이 아닙니다.');

  await _recording.stopAndUnloadAsync();
  await Audio.setAudioModeAsync({ allowsRecordingIOS: false });

  const uri = _recording.getURI();
  _recording = null;

  if (!uri) throw new Error('녹음 파일을 찾을 수 없습니다.');

  // EncodingType.Base64 대신 문자열 직접 사용 (버전 호환)
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: 'base64' as any,
  });

  const mimeType = Platform.OS === 'android' ? 'audio/3gpp' : 'audio/m4a';

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { inlineData: { mimeType, data: base64 } },
            {
              text: '이 음성을 한국어로 정확히 받아쓰기해 주세요. 받아쓰기한 텍스트만 출력하고 다른 설명은 하지 마세요.',
            },
          ],
        }],
        generationConfig: { temperature: 0, maxOutputTokens: 500 },
      }),
    }
  );

  if (!res.ok) throw new Error(`음성 인식 오류: ${res.status}`);

  const json = await res.json();
  const text: string = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';

  if (!text) throw new Error('음성을 인식하지 못했습니다. 다시 시도해 주세요.');
  return text;
}

export function isRecording(): boolean {
  return _recording !== null;
}
