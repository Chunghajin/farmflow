let _uri: string | null = null;
let _base64: string | null = null;
let _barnId: string | null = null;
let _checklistItem: string | null = null;

export function setCaptureUri(uri: string) { _uri = uri; }
export function getCaptureUri(): string | null { return _uri; }
export function setCaptureBase64(b64: string) { _base64 = b64; }
export function getCaptureBase64(): string | null { return _base64; }
export function setCaptureBarnId(id: string | null) { _barnId = id; }
export function getCaptureBarnId(): string | null { return _barnId; }
export function setCaptureChecklistItem(item: string | null) { _checklistItem = item; }
export function getCaptureChecklistItem(): string | null { return _checklistItem; }
export function clearCaptureUri() { _uri = null; _base64 = null; _barnId = null; _checklistItem = null; }
