import {
  useEffect, useEffectEvent, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Camera, Check, Plus, RotateCcw, SwitchCamera, TriangleAlert, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import Button from '../ui/Button';
import { fitWithin, MAX_UPLOAD_BYTES, sizeText } from '../../utils/files';
import { photosToPdf, photoPdfName } from '../../utils/photoPdf';
import { looksBlurry } from '../../utils/sharpness';
import {
  MAX_PAGES, JPEG_QUALITY, bytesOf, cameraTrouble, canUseCamera,
} from '../../utils/camera';

// Take a photo of a paper bill (the user, 2026-12-16: most bills are
// hardcopy). The camera opens in the page -- the back camera on a phone --
// the photo is shown big to check it can be read (a tap zooms to full size,
// and a hint says when it looks blurry), then Retake, Add another page, or
// Upload. The pages go up as one PDF (utils/photoPdf.js), through the same
// upload as a chosen file. The camera stops whenever this closes.
const WANT = { width: { ideal: 3840 }, height: { ideal: 2160 } };

const plural = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`;

/**
 * what: the voucher (or "3 vouchers") the photo is for, for the title.
 * onDone(file): the pages as one PDF File, ready for the upload queue.
 */
export default function CameraDialog({ what, onClose, onDone }) {
  const video = useRef(null);
  const stream = useRef(null);
  const alive = useRef(true);
  const urls = useRef(new Set());
  // Without a camera API (an old browser, or not HTTPS) it says so at once.
  const [state, setState] = useState(() => (canUseCamera() ? 'starting' : 'error')); // starting | live | review | saving | error
  const [trouble, setTrouble] = useState(() => (canUseCamera() ? null : cameraTrouble({ name: 'Unsupported' })));
  const [cameras, setCameras] = useState([]);
  const [cameraId, setCameraId] = useState(null);
  const [shot, setShot] = useState(null); // { blob, url, width, height, blurry }
  const [pages, setPages] = useState([]);
  const [zoom, setZoom] = useState(false);
  const [problem, setProblem] = useState(null);

  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  const urlOf = (blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    return url;
  };
  const drop = (page) => {
    if (!page) return;
    URL.revokeObjectURL(page.url);
    urls.current.delete(page.url);
  };

  // Asks the browser for the camera: the back one, or deviceId.
  const ask = (deviceId) => (canUseCamera()
    ? navigator.mediaDevices.getUserMedia({
      audio: false,
      video: deviceId ? { deviceId: { exact: deviceId }, ...WANT } : { facingMode: { ideal: 'environment' }, ...WANT },
    })
    : Promise.reject(Object.assign(new Error('No camera API'), { name: 'Unsupported' })));

  // The browser's answer: the camera's picture in the page, or why not.
  const opened = async (s, deviceId) => {
    if (!alive.current) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream.current = s;
    if (video.current) {
      video.current.srcObject = s;
      try { await video.current.play?.(); } catch { /* it plays on its own (autoPlay) */ }
    }
    setCameraId(s.getVideoTracks?.()[0]?.getSettings?.().deviceId || deviceId || null);
    setState('live');
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setCameras(all.filter((d) => d.kind === 'videoinput').map((d) => d.deviceId));
    } catch { setCameras([]); }
  };
  const refused = (err) => {
    if (!alive.current) return;
    setTrouble(cameraTrouble(err));
    setState('error');
  };

  // Try again, or Switch camera.
  const start = (deviceId) => {
    stop();
    setState('starting');
    setTrouble(null);
    ask(deviceId).then((s) => opened(s, deviceId), refused);
  };

  const onOpened = useEffectEvent((s) => opened(s));
  const onRefused = useEffectEvent((err) => refused(err));
  const onKey = useEffectEvent((e) => { if (e.key === 'Escape') close(); });
  useEffect(() => {
    alive.current = true;
    if (canUseCamera()) ask().then((s) => onOpened(s), (err) => onRefused(err));
    const key = (e) => onKey(e);
    document.addEventListener('keydown', key);
    const made = urls.current;
    return () => {
      alive.current = false;
      document.removeEventListener('keydown', key);
      stop();
      made.forEach((u) => URL.revokeObjectURL(u));
      made.clear();
    };
  }, []);

  function close() {
    stop();
    onClose();
  }

  const switchCamera = () => {
    if (cameras.length < 2) return;
    const next = cameras[(cameras.indexOf(cameraId) + 1) % cameras.length];
    start(next);
  };

  const take = async () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    setProblem(null);
    const { width, height } = fitWithin(v.videoWidth, v.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(v, 0, 0, width, height);
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY); });
    if (!blob) {
      setProblem('The photo couldn’t be taken. Try again.');
      return;
    }
    setShot({
      blob, url: urlOf(blob), width, height, blurry: looksBlurry(canvas),
    });
    setZoom(false);
    setState('review');
  };

  const retake = () => {
    drop(shot);
    setShot(null);
    setState('live');
  };

  const addPage = () => {
    setPages((p) => [...p, shot]);
    setShot(null);
    setState('live');
  };

  const removePage = (i) => {
    drop(pages[i]);
    setPages((p) => p.filter((_, j) => j !== i));
  };

  const upload = async () => {
    const all = shot ? [...pages, shot] : pages;
    if (!all.length) return;
    setState('saving');
    setProblem(null);
    try {
      const pdf = photosToPdf(await Promise.all(all.map(async (p) => ({ jpeg: await bytesOf(p.blob), width: p.width, height: p.height }))));
      if (pdf.length > MAX_UPLOAD_BYTES) {
        setPages(all);
        setShot(null);
        setProblem(`These ${plural(all.length)} come to ${sizeText(pdf.length)}, more than the ${sizeText(MAX_UPLOAD_BYTES)} one file can be. Remove a page here and upload it as a second file.`);
        setState('live');
        return;
      }
      stop();
      onDone(new File([pdf], photoPdfName(), { type: 'application/pdf' }));
    } catch {
      setProblem('The pages couldn’t be put together. Try again.');
      setState(shot ? 'review' : 'live');
    }
  };

  const count = pages.length + (shot ? 1 : 0);
  const full = pages.length + 1 >= MAX_PAGES;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-2 sm:p-4 whitespace-normal text-left font-normal">
      <div role="dialog" aria-label={`Take a photo — ${what}`} className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-full flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-gray-100">
          <h2 className="min-w-0 break-words text-lg font-semibold text-brand">Take a photo — {what}</h2>
          <button type="button" onClick={close} aria-label="Close the camera" className="shrink-0 p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><X size={18} /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
          <div className="relative bg-black rounded-lg h-[55dvh] min-h-56 overflow-hidden">
            <video
              ref={video}
              autoPlay
              muted
              playsInline
              aria-label="Camera"
              className={`w-full h-full object-contain ${state === 'live' || state === 'starting' ? '' : 'hidden'}`}
            />
            {state === 'starting' && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Opening the camera…</p>}
            {state === 'error' && (
              <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
                <TriangleAlert size={28} aria-hidden="true" className="text-brand-accent" />
                <p className="text-sm max-w-md">{trouble}</p>
                <Button size="sm" variant="outline" className="bg-white" onClick={() => start(cameraId)}>Try again</Button>
              </div>
            )}
            {shot && (state === 'review' || state === 'saving') && (
              <div className={`w-full h-full ${zoom ? 'overflow-auto' : ''}`}>
                <button
                  type="button"
                  onClick={() => setZoom((z) => !z)}
                  aria-label={zoom ? 'Fit the photo to the window' : 'Zoom in to check the text'}
                  className={`block ${zoom ? 'cursor-zoom-out' : 'w-full h-full cursor-zoom-in'}`}
                >
                  <img src={shot.url} alt={`Page ${pages.length + 1}`} className={zoom ? 'max-w-none' : 'w-full h-full object-contain'} />
                </button>
                <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded bg-black/60 px-2 py-1 text-xs text-white pointer-events-none">
                  {zoom ? <ZoomOut size={12} aria-hidden="true" /> : <ZoomIn size={12} aria-hidden="true" />}
                  {zoom ? 'Tap to fit' : 'Tap to zoom'}
                </span>
              </div>
            )}
          </div>

          {state === 'live' && <p className="text-xs text-gray-500">Lay the bill flat in good light and fill the frame with it. Hold still when you take the photo.</p>}
          {state === 'review' && shot && (
            shot.blurry ? (
              <p role="note" className="flex items-start gap-2 text-sm rounded-lg px-3 py-2 bg-amber-50 text-amber-900 border border-amber-200">
                <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                This may be blurry. Zoom in and check the text can be read, or retake it.
              </p>
            ) : <p className="text-sm text-gray-600">Is it clear? Zoom in to check the amounts and numbers can be read.</p>
          )}
          {problem && <p role="alert" className="text-sm rounded-lg px-3 py-2 bg-red-50 text-red-800">{problem}</p>}

          {pages.length > 0 && (
            <ul aria-label="Pages taken" className="flex gap-2 overflow-x-auto pb-1">
              {pages.map((p, i) => (
                <li key={p.url} className="relative shrink-0">
                  <img src={p.url} alt={`Page ${i + 1}`} className="h-16 w-12 object-cover rounded border border-gray-200" />
                  <span className="block text-center text-[11px] text-gray-500">Page {i + 1}</span>
                  <button type="button" aria-label={`Remove page ${i + 1}`} onClick={() => removePage(i)} className="absolute -top-1.5 -right-1.5 rounded-full bg-white border border-gray-300 p-0.5 text-gray-600 hover:bg-gray-100">
                    <X size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-gray-100">
          {state === 'live' && (
            <>
              {cameras.length > 1 && <Button variant="ghost" onClick={switchCamera}><SwitchCamera size={16} /> Switch camera</Button>}
              {pages.length > 0 && <Button variant="outline" onClick={upload}><Check size={16} /> Upload ({plural(pages.length)})</Button>}
              <Button onClick={take} disabled={pages.length >= MAX_PAGES}><Camera size={16} /> Take photo</Button>
            </>
          )}
          {(state === 'review' || state === 'saving') && (
            <>
              <Button variant="ghost" onClick={retake} disabled={state === 'saving'}><RotateCcw size={16} /> Retake</Button>
              <Button variant="outline" onClick={addPage} disabled={full || state === 'saving'} title={full ? `A bill can have at most ${MAX_PAGES} pages here` : undefined}>
                <Plus size={16} /> Add another page
              </Button>
              <Button onClick={upload} loading={state === 'saving'}><Check size={16} /> Upload ({plural(count)})</Button>
            </>
          )}
          {state === 'error' && <Button variant="ghost" onClick={close}>Close</Button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
