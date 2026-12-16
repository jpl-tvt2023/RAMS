// The camera for a paper bill (components/files/CameraDialog.jsx): its limits,
// why it didn't open, and reading a photo's bytes for the PDF.
export const MAX_PAGES = 10;
export const JPEG_QUALITY = 0.85;

export const canUseCamera = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

// Why the camera didn't open, in words that say what to do.
export function cameraTrouble(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'RAMS isn’t allowed to use the camera. Click the camera or lock icon in the address bar, allow the camera for this site, then click Try again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device. Use Upload to add a photo or scan of the bill instead.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is being used by another app (a video call, perhaps). Close it, then click Try again.';
    case 'Unsupported':
      return 'This browser can’t open the camera here. Use Upload to add a photo or scan of the bill instead.';
    default:
      return 'The camera couldn’t be opened. Click Try again, or use Upload instead.';
  }
}

// A blob's bytes (FileReader where Blob has no arrayBuffer, as in older browsers).
export async function bytesOf(blob) {
  const buffer = blob.arrayBuffer ? await blob.arrayBuffer() : await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
  return new Uint8Array(buffer);
}
