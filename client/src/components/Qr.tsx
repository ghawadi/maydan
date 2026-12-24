import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { useI18n } from '../lib/i18n';
import { Modal } from './ui';

/** Render a scannable QR code for a URL (pure client-side, no external service). */
export function QrCanvas({ text, size = 128 }: { text: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !text) return;
    let alive = true;
    QRCode.toCanvas(canvas, text, {
      width: size,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0B1024', light: '#FFFFFF' },
    }).catch(() => {
      if (alive) {
        /* ignore render errors (e.g. hidden canvas) */
      }
    });
    return () => {
      alive = false;
    };
  }, [text, size]);
  return <canvas ref={ref} width={size} height={size} className="qr-canvas" style={{ width: size, height: size }} aria-label={text} />;
}

/** In-app camera QR scanner (uses the device camera + jsQR). */
export function QrScanner({ open, onClose, onCode }: { open: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const workCanvas = useRef<HTMLCanvasElement | null>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let lastScan = 0;
    let reported = 0;
    setError('');

    const stop = () => {
      stopped = true;
      cancelAnimationFrame(raf);
      if (stream) {
        for (const tr of stream.getTracks()) tr.stop();
        stream = null;
      }
    };

    const start = async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setError(t('join.scanError'));
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) {
          for (const tr of stream.getTracks()) tr.stop();
          return;
        }
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = stream;
        v.setAttribute('playsinline', 'true');
        await v.play().catch(() => {});
        const tick = () => {
          if (stopped) return;
          raf = requestAnimationFrame(tick);
          const now = performance.now();
          if (now - lastScan < 140) return;
          lastScan = now;
          if (!v.videoWidth || !v.videoHeight) return;
          const w = 380;
          const h = Math.max(1, Math.round((w * v.videoHeight) / v.videoWidth));
          let cv = workCanvas.current;
          if (!cv) {
            cv = document.createElement('canvas');
            workCanvas.current = cv;
          }
          if (cv.width !== w || cv.height !== h) {
            cv.width = w;
            cv.height = h;
          }
          const ctx = cv.getContext('2d', { willReadFrequently: true } as CanvasRenderingContext2DSettings);
          if (!ctx) return;
          ctx.drawImage(v, 0, 0, w, h);
          try {
            const img = ctx.getImageData(0, 0, w, h);
            const res = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
            if (!res || !res.data) return;
            const text = String(res.data);
            const m =
              text.match(/\/join\/([A-Za-z0-9]{5})/i) ||
              text.match(/[?&]code=([A-Za-z0-9]{5})/i) ||
              text.trim().match(/^([A-Za-z0-9]{5})$/);
            if (m) {
              const code = m[1].toUpperCase();
              stop();
              onCodeRef.current(code);
            } else if (now - reported > 1500) {
              reported = now;
              setError(t('join.scanNotFound'));
            }
          } catch {
            /* ignore frame errors */
          }
        };
        raf = requestAnimationFrame(tick);
      } catch {
        setError(t('join.scanError'));
      }
    };
    void start();
    return () => stop();
  }, [open, t]);

  return (
    <Modal open={open} onClose={onClose} title={t('join.scanTitle')}>
      <div className="scan-box">
        <video ref={videoRef} className="scan-video" muted playsInline />
        <div className="scan-frame" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
      <p className="muted small center-text">{t('join.scanHint')}</p>
      {error && <div className="form-error">{error}</div>}
    </Modal>
  );
}
