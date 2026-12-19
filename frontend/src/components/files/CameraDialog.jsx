import {
  useEffect, useEffectEvent, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Camera, Check, Flashlight, FlashlightOff, ImagePlus, Plus, RotateCcw, SwitchCamera, TriangleAlert, Upload, X, ZoomIn, ZoomOut,
} from 'lucide-react';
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
//
// Built for a phone first (the user, 2026-12-20: "if we are using the camera
// to click pictures for attachment ... it should be mobile friendly", in RAMS
// and ROMS alike). RAMS and ROMS share ONE camera design -- ROMS's is
// frontend/src/components/bills/BillCameraModal.jsx -- so a change to the
// layout or the behaviour below goes in both:
//   - full screen on a phone or tablet, a dialog on a PC
//   - the picture between a top bar (close, title, torch, switch camera) and
//     a bottom bar in thumb reach (a big round shutter); on a phone held
//     sideways the bar moves to the right
//   - each shot shown big to check before it is used
//   - the camera stops when the tab is hidden and starts again on return
//   - the phone's Back closes the camera, not the page
//   - where the camera can't open in the page, the phone's own camera app
//     (an <input capture>, which needs no permission from the page)
// What RAMS keeps of its own: the pages wait here and go up as one PDF, so
// closing with pages taken asks first -- they'd be lost.
const WANT = { width: { ideal: 3840 }, height: { ideal: 2160 } };
// Full screen on a phone or a tablet, a dialog on a PC.
const FULL_QUERY = '(max-width: 639px), (pointer: coarse)';

const plural = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`;

function useFullScreen() {
  const [full, setFull] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(FULL_QUERY).matches));
  useEffect(() => {
    const mq = window.matchMedia?.(FULL_QUERY);
    if (!mq?.addEventListener) return undefined;
    const changed = () => setFull(mq.matches);
    mq.addEventListener('change', changed);
    return () => mq.removeEventListener('change', changed);
  }, []);
  return full;
}

const ROUND = 'inline-flex items-center justify-center w-11 h-11 rounded-full bg-black/40 text-white hover:bg-black/60 disabled:opacity-40';
const PILL = 'inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-full text-sm font-medium whitespace-nowrap disabled:opacity-40';

/**
 * what: the voucher (or "3 vouchers") the photo is for, for the title.
 * onDone(file): the pages as one PDF File, ready for the upload queue.
 * onUploadInstead(): when given, offered where the camera won't open.
 */
export default function CameraDialog({
  what, onClose, onDone, onUploadInstead,
}) {
  const full = useFullScreen();
  const video = useRef(null);
  const stream = useRef(null);
  const appInput = useRef(null);
  const shutter = useRef(null);
  const alive = useRef(true);
  const urls = useRef(new Set());
  // Without a camera API (an old browser, or not HTTPS) it says so at once.
  const [state, setState] = useState(() => (canUseCamera() ? 'starting' : 'error')); // starting | live | review | saving | paused | error
  const [trouble, setTrouble] = useState(() => (canUseCamera() ? null : cameraTrouble({ name: 'Unsupported' })));
  const [cameras, setCameras] = useState([]);
  const [cameraId, setCameraId] = useState(null);
  const [torch, setTorch] = useState(null); // null: none; else { on }
  const [shot, setShot] = useState(null); // { blob, url, width, height, blurry }
  const [pages, setPages] = useState([]);
  const [zoom, setZoom] = useState(false);
  const [problem, setProblem] = useState(null);
  const [confirming, setConfirming] = useState(false);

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

  // The browser's answer: the camera's picture in the page, or why not. A
  // shot being checked stays on screen while the camera comes back behind it.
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
    const track = s.getVideoTracks?.()[0];
    setCameraId(track?.getSettings?.().deviceId || deviceId || null);
    setTorch(track?.getCapabilities?.().torch ? { on: false } : null);
    setState((now) => (now === 'review' || now === 'saving' ? now : 'live'));
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setCameras(all.filter((d) => d.kind === 'videoinput').map((d) => d.deviceId));
    } catch { setCameras([]); }
  };
  const refused = (err) => {
    if (!alive.current) return;
    setTrouble(cameraTrouble(err));
    setState((now) => (now === 'review' || now === 'saving' ? now : 'error'));
  };

  // Try again, or Switch camera.
  const start = (deviceId) => {
    stop();
    setState('starting');
    setTrouble(null);
    setTorch(null);
    ask(deviceId).then((s) => opened(s, deviceId), refused);
  };

  function close() {
    stop();
    onClose();
  }
  // Closing loses the pages not yet uploaded, so with any it asks first.
  function requestClose() {
    if (state === 'saving') return;
    if (pages.length || shot) setConfirming(true);
    else close();
  }

  const onOpened = useEffectEvent((s) => opened(s));
  const onRefused = useEffectEvent((err) => refused(err));
  const onKey = useEffectEvent((e) => {
    if (e.key !== 'Escape') return;
    if (confirming) setConfirming(false);
    else requestClose();
  });
  // A hidden tab keeps the camera light on for nothing: stop it, and start it
  // again when the tab is back. Pages and a shot being checked stay.
  const onVisibility = useEffectEvent(() => {
    if (document.hidden) {
      stop();
      if (state === 'live' || state === 'starting') setState('paused');
    } else if (state === 'paused' || ((state === 'review' || state === 'saving') && !stream.current)) {
      if (state === 'paused') start(cameraId);
      else ask(cameraId).then((s) => opened(s, cameraId), () => {});
    }
  });
  // The phone's Back: with pages taken it asks (a second Back discards them);
  // with none it just closes.
  const onBack = useEffectEvent(() => {
    if (confirming || !(pages.length || shot)) {
      close();
      return true;
    }
    setConfirming(true);
    return false;
  });
  useEffect(() => {
    alive.current = true;
    if (canUseCamera()) ask().then((s) => onOpened(s), (err) => onRefused(err));
    const key = (e) => onKey(e);
    const visibility = () => onVisibility();
    document.addEventListener('keydown', key);
    document.addEventListener('visibilitychange', visibility);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const made = urls.current;
    return () => {
      alive.current = false;
      document.removeEventListener('keydown', key);
      document.removeEventListener('visibilitychange', visibility);
      document.body.style.overflow = before;
      stop();
      made.forEach((u) => URL.revokeObjectURL(u));
      made.clear();
    };
  }, []);

  // An entry of our own in the history (same URL, so the router sees no
  // change) that the phone's Back takes off. Closing any other way takes it off
  // too -- a moment later, so React's dev double-mount doesn't close the camera
  // it has just opened again.
  useEffect(() => {
    let mark = `${Date.now()}-${Math.random()}`;
    let gone = false;
    const push = () => window.history.pushState({ ...(window.history.state || {}), ramsCamera: mark }, '');
    push();
    const pop = () => {
      if (onBack()) { gone = true; return; }
      mark = `${Date.now()}-${Math.random()}`;
      push(); // still open, asking: Back again discards
    };
    window.addEventListener('popstate', pop);
    return () => {
      window.removeEventListener('popstate', pop);
      if (!gone) {
        const mine = mark;
        setTimeout(() => { if (window.history.state?.ramsCamera === mine) window.history.back(); }, 0);
      }
    };
  }, []);

  useEffect(() => { if (state === 'live') shutter.current?.focus?.(); }, [state]);

  const switchCamera = () => {
    if (cameras.length < 2) return;
    const next = cameras[(cameras.indexOf(cameraId) + 1) % cameras.length];
    start(next);
  };

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks?.()[0];
    if (!track || !torch) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch.on }] });
      setTorch({ on: !torch.on });
    } catch { setTorch(null); }
  };

  // A canvas holding the page, as the page itself.
  const pageOf = async (canvas, width, height) => {
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY); });
    if (!blob) return null;
    return {
      blob, url: urlOf(blob), width, height, blurry: looksBlurry(canvas),
    };
  };

  const take = async () => {
    const v = video.current;
    if (state !== 'live' || !v?.videoWidth) return;
    setProblem(null);
    const { width, height } = fitWithin(v.videoWidth, v.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(v, 0, 0, width, height);
    const page = await pageOf(canvas, width, height);
    if (!page) {
      setProblem('The photo couldn’t be taken. Try again.');
      return;
    }
    setShot(page);
    setZoom(false);
    setState('review');
  };

  // A photo from the phone's camera app: made a page the same way, the right
  // way up and no bigger than a page taken here.
  const fromApp = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProblem(null);
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const { width, height } = fitWithin(bitmap.width, bitmap.height);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
      const page = await pageOf(canvas, width, height);
      if (!page) throw new Error('no page');
      if (shot) setPages((p) => [...p, shot]);
      setShot(page);
      setZoom(false);
      setState('review');
    } catch {
      setProblem('That photo couldn’t be read. Take it again, or use Upload.');
    } finally {
      bitmap?.close?.();
    }
  };

  // Back to the camera after a shot: it may have stopped (a hidden tab, or it
  // never opened and the shot came from the camera app).
  const backToCamera = () => {
    if (stream.current) setState('live');
    else start(cameraId);
  };

  const retake = () => {
    drop(shot);
    setShot(null);
    backToCamera();
  };

  const addPage = () => {
    setPages((p) => [...p, shot]);
    setShot(null);
    backToCamera();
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
        backToCamera();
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
  const atMax = pages.length + 1 >= MAX_PAGES;
  const reviewing = shot && (state === 'review' || state === 'saving');
  const live = !reviewing && (state === 'live' || state === 'starting' || state === 'paused');
  const failed = !reviewing && state === 'error';

  // ------------------------------------------------------------------ layout

  // A phone held sideways only: a PC's window is landscape too.
  const side = (cls) => (full ? cls : '');
  const shell = full
    ? 'fixed inset-0 z-[60] bg-black text-white flex flex-col landscape:flex-row h-[100dvh] overscroll-contain select-none whitespace-normal text-left font-normal'
    : 'fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 whitespace-normal text-left font-normal';
  const stage = full ? 'relative flex-1 min-h-0 min-w-0 bg-black' : 'relative h-[60dvh] min-h-64 bg-black';
  const bar = full
    ? 'shrink-0 grid grid-cols-3 items-center gap-2 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black landscape:grid-cols-1 landscape:grid-rows-3 landscape:w-44 landscape:px-3 landscape:py-[max(1rem,env(safe-area-inset-bottom))] landscape:pr-[max(0.75rem,env(safe-area-inset-right))]'
    : 'grid grid-cols-3 items-center gap-2 px-4 py-3 bg-black';

  const topBar = (
    <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-2 px-2 pb-6 pt-[max(0.5rem,env(safe-area-inset-top))] bg-gradient-to-b from-black/70 to-transparent">
      <button type="button" onClick={requestClose} aria-label="Close the camera" className={ROUND}><X size={22} /></button>
      <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-white">Take a photo — {what}</h2>
      {live && torch && (
        <button type="button" onClick={toggleTorch} aria-label={torch.on ? 'Turn the torch off' : 'Turn the torch on'} aria-pressed={torch.on} className={ROUND}>
          {torch.on ? <FlashlightOff size={20} /> : <Flashlight size={20} />}
        </button>
      )}
      {live && cameras.length > 1 && (
        <button type="button" onClick={switchCamera} aria-label="Switch camera" className={ROUND}><SwitchCamera size={20} /></button>
      )}
    </div>
  );

  // The hint, any problem, and the pages taken, along the picture's foot.
  const foot = (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 p-3">
      {live && state === 'live' && !pages.length && (
        <p className="w-fit max-w-full rounded-lg bg-black/60 px-3 py-1.5 text-center text-xs text-white/90">
          Lay the bill flat in good light and fill the frame with it. Hold still when you take the photo.
        </p>
      )}
      {reviewing && (
        shot.blurry ? (
          <p role="note" className="flex w-fit max-w-full items-start gap-2 rounded-lg bg-amber-400 px-3 py-1.5 text-xs text-amber-950">
            <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            This may be blurry. Zoom in and check the text can be read, or retake it.
          </p>
        ) : (
          <p className="w-fit max-w-full rounded-lg bg-black/60 px-3 py-1.5 text-center text-xs text-white">
            Is it clear? Zoom in to check the amounts and numbers can be read.
          </p>
        )
      )}
      {problem && <p role="alert" className="w-fit max-w-full rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-800">{problem}</p>}
      {pages.length > 0 && (
        <ul aria-label="Pages taken" className="pointer-events-auto flex max-w-full gap-2 overflow-x-auto pt-1.5 pb-1">
          {pages.map((p, i) => (
            <li key={p.url} className="relative shrink-0">
              <img src={p.url} alt={`Page ${i + 1}`} className="h-16 w-12 rounded border border-white/40 object-cover" />
              <span className="block text-center text-[11px] text-white/80">Page {i + 1}</span>
              <button type="button" aria-label={`Remove page ${i + 1}`} onClick={() => removePage(i)} className="absolute -top-1.5 -right-1.5 rounded-full border border-gray-300 bg-white p-1 text-gray-700 hover:bg-gray-100">
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const picture = (
    <div className={stage}>
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        aria-label="Camera"
        className={`w-full h-full object-contain touch-none ${live ? '' : 'hidden'}`}
      />
      {state === 'starting' && !reviewing && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Opening the camera…</p>}
      {state === 'paused' && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Starting the camera again…</p>}
      {failed && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
          <TriangleAlert size={28} aria-hidden="true" className="text-brand-accent" />
          <p className="max-w-md text-sm text-white/90">{trouble}</p>
          <div className="flex w-full max-w-xs flex-col gap-2">
            <button type="button" onClick={() => appInput.current?.click()} className={`${PILL} bg-white text-brand`}>
              <ImagePlus size={18} aria-hidden="true" /> Use phone&apos;s camera app
            </button>
            {onUploadInstead && (
              <button type="button" onClick={onUploadInstead} className={`${PILL} border border-white/60 text-white`}>
                <Upload size={18} aria-hidden="true" /> Choose a file instead
              </button>
            )}
            <button type="button" onClick={() => start(cameraId)} className={`${PILL} text-white/80 hover:text-white`}>Try again</button>
          </div>
        </div>
      )}
      {reviewing && (
        <div className={`absolute inset-0 ${zoom ? 'overflow-auto' : ''}`}>
          <button
            type="button"
            onClick={() => setZoom((z) => !z)}
            aria-label={zoom ? 'Fit the photo to the window' : 'Zoom in to check the text'}
            className={`block ${zoom ? 'cursor-zoom-out' : 'w-full h-full cursor-zoom-in'}`}
          >
            <img src={shot.url} alt={`Page ${pages.length + 1}`} className={zoom ? 'max-w-none' : 'w-full h-full object-contain'} />
          </button>
          <span className="pointer-events-none absolute top-16 right-2 inline-flex items-center gap-1 rounded bg-black/60 px-2 py-1 text-xs text-white">
            {zoom ? <ZoomOut size={12} aria-hidden="true" /> : <ZoomIn size={12} aria-hidden="true" />}
            {zoom ? 'Tap to fit' : 'Tap to zoom'}
          </span>
        </div>
      )}
      {foot}
      {full && topBar}
      {confirming && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-6">
          <div role="alertdialog" aria-label="Discard the pages?" className="w-full max-w-sm rounded-2xl bg-white p-5 text-gray-800 shadow-2xl">
            <p className="text-base font-semibold text-brand">Discard {plural(count)}?</p>
            <p className="mt-1 text-sm text-gray-600">They haven’t been uploaded yet. Closing the camera throws them away.</p>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setConfirming(false)} className={`${PILL} border border-gray-300 text-gray-700 hover:bg-gray-50`}>Keep them</button>
              <button type="button" onClick={close} className={`${PILL} bg-danger text-white hover:bg-danger/90`}>Discard</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const reviewBar = (
    <div className={bar}>
      <button type="button" onClick={retake} disabled={state === 'saving'} className={`${PILL} justify-self-start ${side('landscape:justify-self-stretch')} text-white hover:bg-white/10`}>
        <RotateCcw size={18} aria-hidden="true" /> Retake
      </button>
      <button
        type="button"
        onClick={addPage}
        disabled={atMax || state === 'saving'}
        title={atMax ? `A bill can have at most ${MAX_PAGES} pages here` : undefined}
        className={`${PILL} justify-self-center ${side('landscape:justify-self-stretch')} border border-white/60 text-white hover:bg-white/10`}
      >
        <Plus size={18} aria-hidden="true" /> Add another page
      </button>
      <button type="button" onClick={upload} disabled={state === 'saving'} className={`${PILL} justify-self-end ${side('landscape:justify-self-stretch')} bg-white text-brand font-semibold`}>
        {state === 'saving' ? <span className="h-4 w-4 animate-spin rounded-full border-b-2 border-current" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
        Upload ({plural(count)})
      </button>
    </div>
  );

  const liveBar = (
    <div className={bar}>
      <div className={`justify-self-start ${side('landscape:justify-self-center')}`}>
        {!pages.length && (
          <button type="button" onClick={() => appInput.current?.click()} className="text-xs text-white/70 underline hover:text-white">
            Camera app
          </button>
        )}
      </div>
      <button
        ref={shutter}
        type="button"
        onClick={take}
        disabled={state !== 'live' || pages.length >= MAX_PAGES}
        aria-label={state === 'live' ? 'Take photo' : 'Opening the camera'}
        className="justify-self-center w-[72px] h-[72px] rounded-full border-4 border-white bg-white/20 p-1 disabled:opacity-40 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/50"
      >
        <span className="flex w-full h-full items-center justify-center rounded-full bg-white text-brand">
          <Camera size={22} aria-hidden="true" />
        </span>
      </button>
      <div className={`justify-self-end ${side('landscape:justify-self-center')}`}>
        {pages.length > 0 && (
          <button type="button" onClick={upload} className={`${PILL} bg-white text-brand font-semibold`}>
            <Check size={18} aria-hidden="true" /> Upload ({plural(pages.length)})
          </button>
        )}
      </div>
    </div>
  );

  const controls = reviewing ? reviewBar : live ? liveBar : null;

  const appInputEl = <input ref={appInput} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Photo from the camera app" onChange={fromApp} />;

  return createPortal(
    <div className={shell}>
      {full ? (
        <div role="dialog" aria-modal="true" aria-label={`Take a photo — ${what}`} className="contents">
          {appInputEl}
          {picture}
          {controls}
        </div>
      ) : (
        <div role="dialog" aria-modal="true" aria-label={`Take a photo — ${what}`} className="relative w-full max-w-3xl overflow-hidden rounded-2xl bg-black text-white shadow-2xl">
          {appInputEl}
          {picture}
          {topBar}
          {controls}
        </div>
      )}
    </div>,
    document.body,
  );
}
