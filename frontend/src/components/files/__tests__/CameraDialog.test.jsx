import {
  describe, test, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen, within, waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CameraDialog from '../CameraDialog';
import { cameraTrouble, bytesOf } from '../../../utils/camera';

// The camera for a paper bill (the user, 2026-12-16): take, check, add pages,
// upload as one PDF. jsdom has no camera, video or canvas, so they are faked.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
let track;
let saved;

function fakeCamera({ fail, cameras = ['cam1'] } = {}) {
  track = { stop: vi.fn(), getSettings: () => ({ deviceId: 'cam1' }) };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  navigator.mediaDevices = {
    getUserMedia: vi.fn(() => (fail ? Promise.reject(Object.assign(new Error('no'), { name: fail })) : Promise.resolve(stream))),
    enumerateDevices: vi.fn(async () => cameras.map((deviceId) => ({ kind: 'videoinput', deviceId }))),
  };
}

beforeEach(() => {
  saved = {
    play: HTMLMediaElement.prototype.play,
    getContext: HTMLCanvasElement.prototype.getContext,
    toBlob: HTMLCanvasElement.prototype.toBlob,
  };
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 1600 });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 1200 });
  // A flat grey frame: nothing sharp in it, so it "looks blurry".
  HTMLCanvasElement.prototype.getContext = function getContext() {
    return { drawImage: vi.fn(), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(128) }) };
  };
  HTMLCanvasElement.prototype.toBlob = function toBlob(cb) { cb(new Blob([JPEG], { type: 'image/jpeg' })); };
  URL.createObjectURL = vi.fn(() => `blob:${Math.random()}`);
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  HTMLMediaElement.prototype.play = saved.play;
  HTMLCanvasElement.prototype.getContext = saved.getContext;
  HTMLCanvasElement.prototype.toBlob = saved.toBlob;
  delete HTMLVideoElement.prototype.videoWidth;
  delete HTMLVideoElement.prototype.videoHeight;
  delete navigator.mediaDevices;
});

const open = () => {
  const onDone = vi.fn();
  const onClose = vi.fn();
  render(<CameraDialog what="Payment 1543" onDone={onDone} onClose={onClose} />);
  return { onDone, onClose, dialog: screen.getByRole('dialog', { name: 'Take a photo — Payment 1543' }) };
};

describe('the camera', () => {
  test('opens the back camera; take, check, add a page, upload: one PDF of both pages', async () => {
    fakeCamera();
    const { dialog, onDone } = open();
    const user = userEvent.setup();
    await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    }));
    await user.click(await within(dialog).findByRole('button', { name: /Take photo/ }));

    // Check it: shown big, a tap zooms, and a hint when it looks blurry.
    expect(await within(dialog).findByRole('img', { name: 'Page 1' })).toBeInTheDocument();
    expect(within(dialog).getByRole('note')).toHaveTextContent('This may be blurry');
    await user.click(within(dialog).getByRole('button', { name: 'Zoom in to check the text' }));
    expect(within(dialog).getByRole('button', { name: 'Fit the photo to the window' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Add another page/ }));
    const tray = within(dialog).getByRole('list', { name: 'Pages taken' });
    expect(within(tray).getAllByRole('listitem')).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: /Take photo/ }));
    await user.click(await within(dialog).findByRole('button', { name: /Upload \(2 pages\)/ }));

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const file = onDone.mock.calls[0][0];
    expect(file.name).toMatch(/^Bill photo \d{4}-\d\d-\d\d \d\d\.\d\d\.pdf$/);
    expect(file.type).toBe('application/pdf');
    const body = new TextDecoder('latin1').decode(await bytesOf(file));
    expect(body.startsWith('%PDF-')).toBe(true);
    expect(body).toContain('/Count 2');
    expect(body).toContain('/Length 9 >>\nstream\nÿØÿà'); // each photo's JPEG, as taken
    expect(track.stop).toHaveBeenCalled(); // the camera is off once it's done
  });

  test('Retake throws the photo away; a page in the tray can be removed', async () => {
    fakeCamera();
    const { dialog } = open();
    const user = userEvent.setup();
    await user.click(await within(dialog).findByRole('button', { name: /Take photo/ }));
    await user.click(await within(dialog).findByRole('button', { name: /Retake/ }));
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Take photo/ }));
    await user.click(await within(dialog).findByRole('button', { name: /Add another page/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Remove page 1' }));
    expect(within(dialog).queryByRole('list', { name: 'Pages taken' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Upload/ })).not.toBeInTheDocument();
  });

  test('closing (the cross or Esc) stops the camera', async () => {
    fakeCamera();
    const { dialog, onClose } = open();
    const user = userEvent.setup();
    await within(dialog).findByRole('button', { name: /Take photo/ });
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalled();
  });

  test('with two cameras, Switch camera opens the other one', async () => {
    fakeCamera({ cameras: ['cam1', 'cam2'] });
    const { dialog } = open();
    const user = userEvent.setup();
    await user.click(await within(dialog).findByRole('button', { name: /Switch camera/ }));
    await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenLastCalledWith({
      audio: false, video: { deviceId: { exact: 'cam2' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    }));
  });

  test('a refused camera says how to allow it, and Try again asks again', async () => {
    fakeCamera({ fail: 'NotAllowedError' });
    const { dialog } = open();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('RAMS isn’t allowed to use the camera');
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(2));
  });

  test('no camera API at all points to Upload', async () => {
    const { dialog } = open();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This browser can’t open the camera here. Use Upload');
  });

  // Built for a phone (the user, 2026-12-20): pages wait here until Upload, so
  // closing with any asks first -- the cross, Esc, or the phone's Back.
  test('closing with pages taken asks before throwing them away', async () => {
    fakeCamera();
    const { dialog, onClose } = open();
    const user = userEvent.setup();
    await user.click(await within(dialog).findByRole('button', { name: /Take photo/ }));
    await user.click(await within(dialog).findByRole('button', { name: /Add another page/ }));

    await user.click(within(dialog).getByRole('button', { name: 'Close the camera' }));
    const ask = within(dialog).getByRole('alertdialog', { name: 'Discard the pages?' });
    expect(ask).toHaveTextContent('Discard 1 page?');
    await user.click(within(ask).getByRole('button', { name: 'Keep them' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(1);

    await user.keyboard('{Escape}');
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(track.stop).toHaveBeenCalled();
  });

  test('the phone\'s Back closes the camera, not the page -- asking first when pages are taken', async () => {
    fakeCamera();
    const { dialog, onClose } = open();
    const user = userEvent.setup();
    await user.click(await within(dialog).findByRole('button', { name: /Take photo/ }));
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(within(dialog).getByRole('alertdialog', { name: 'Discard the pages?' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')); }); // Back again: discard
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('with no pages, Back just closes', async () => {
    fakeCamera();
    const { dialog, onClose } = open();
    await within(dialog).findByRole('button', { name: /Take photo/ });
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('where the camera won\'t open, a photo from the phone\'s camera app becomes a page', async () => {
    fakeCamera({ fail: 'NotAllowedError' });
    const close = vi.fn();
    globalThis.createImageBitmap = vi.fn(async () => ({ width: 3000, height: 4000, close }));
    try {
      const { dialog, onDone } = open();
      const user = userEvent.setup();
      expect(await within(dialog).findByRole('button', { name: /Use phone.s camera app/ })).toBeInTheDocument();
      await user.upload(within(dialog).getByLabelText('Photo from the camera app'), new File([JPEG], 'IMG_1.jpg', { type: 'image/jpeg' }));
      expect(await within(dialog).findByRole('img', { name: 'Page 1' })).toBeInTheDocument();
      expect(createImageBitmap).toHaveBeenCalledWith(expect.any(File), { imageOrientation: 'from-image' });
      expect(close).toHaveBeenCalled();
      await user.click(within(dialog).getByRole('button', { name: /Upload \(1 page\)/ }));
      await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
      expect(new TextDecoder('latin1').decode(await bytesOf(onDone.mock.calls[0][0]))).toContain('/Count 1');
    } finally {
      delete globalThis.createImageBitmap;
    }
  });

  test('Choose a file instead, when the page offers it', async () => {
    fakeCamera({ fail: 'NotFoundError' });
    const onUploadInstead = vi.fn();
    render(<CameraDialog what="Payment 1543" onDone={vi.fn()} onClose={vi.fn()} onUploadInstead={onUploadInstead} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: /Choose a file instead/ }));
    expect(onUploadInstead).toHaveBeenCalled();
  });

  test('each reason in plain words', () => {
    expect(cameraTrouble({ name: 'NotFoundError' })).toMatch(/^No camera was found/);
    expect(cameraTrouble({ name: 'NotReadableError' })).toMatch(/used by another app/);
    expect(cameraTrouble(new Error('?'))).toMatch(/couldn’t be opened/);
  });
});
