import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { callEdgeAsUser } from './edge';

// 받아쓰기는 Edge Function(ai-assist, task: transcribe)이 로그인 사용자 확인 후 Gemini로 처리한다.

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

  // 비로그인이면 EdgeAuthError('로그인이 필요합니다.')가 그대로 올라간다
  const { text: raw } = await callEdgeAsUser<{ text?: string }>('ai-assist', {
    task: 'transcribe',
    audioBase64: base64,
    mimeType,
  });
  const text = (raw ?? '').trim();

  if (!text) throw new Error('음성을 인식하지 못했습니다. 다시 시도해 주세요.');
  return text;
}

export function isRecording(): boolean {
  return _recording !== null;
}
