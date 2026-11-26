export async function startRecording(): Promise<void> {
  throw new Error('음성 입력은 모바일 앱에서만 사용할 수 있습니다.\nExpo Go 앱으로 접속해 주세요.');
}

export async function stopAndTranscribe(): Promise<string> {
  throw new Error('음성 입력은 모바일 앱에서만 사용할 수 있습니다.');
}

export function isRecording(): boolean {
  return false;
}
