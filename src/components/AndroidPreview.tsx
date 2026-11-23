import { useEffect, useRef, useState } from 'react';
import { ExternalLink, RotateCw, Smartphone, X } from 'lucide-react';

// Marks the nested iframe document so it does not render its own launcher.
const PREVIEW_PARAM = 'androidPreview';

interface Device {
  id: string;
  label: string;
  width: number;
  height: number;
}

const DEVICES: Device[] = [
  { id: 'pixel-7', label: 'Pixel 7', width: 412, height: 915 },
  { id: 'pixel-5', label: 'Pixel 5', width: 393, height: 851 },
  { id: 'compact', label: '360 dp', width: 360, height: 800 },
  { id: 'tablet', label: 'Tablet', width: 600, height: 960 },
];

function isEmbeddedPreview(): boolean {
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true;
  }
  return new URLSearchParams(window.location.search).has(PREVIEW_PARAM);
}

function buildPreviewUrl(): string {
  const url = new URL(window.location.href);
  url.searchParams.set(PREVIEW_PARAM, '1');
  url.hash = '';
  return url.toString();
}

/**
 * Dev-only phone-sized preview of the app.
 *
 * The mobile layout is driven by viewport breakpoints, so a narrow container
 * inside the desktop window is not enough. The preview renders the app in an
 * iframe whose viewport is an actual phone size, which exercises the same
 * `md:`/`lg:` classes and the mobile logging bar as an Android build.
 */
export function AndroidPreview() {
  const [eligible] = useState(() => !isEmbeddedPreview());
  const [isOpen, setIsOpen] = useState(false);
  const [device, setDevice] = useState<Device>(DEVICES[0]);
  const [landscape, setLandscape] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [scale, setScale] = useState(1);
  const [src] = useState(buildPreviewUrl);
  const stageRef = useRef<HTMLDivElement>(null);

  const width = landscape ? device.height : device.width;
  const height = landscape ? device.width : device.height;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  // Shrink the phone frame when the window is too small to show it 1:1.
  useEffect(() => {
    if (!isOpen) return;
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const rect = stage.getBoundingClientRect();
      const next = Math.min(1, (rect.width - 32) / width, (rect.height - 32) / height);
      setScale(Math.max(0.2, next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [isOpen, width, height]);

  if (!eligible) return null;

  const chip = (active: boolean) => ({
    backgroundColor: active ? '#243F83' : 'transparent',
    color: active ? '#FFFDF7' : 'var(--ink-blue)',
    border: `1px solid ${active ? '#243F83' : 'var(--outlineVariant)'}`,
  });

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="fixed right-4 bottom-24 md:bottom-4 z-30 flex items-center gap-2 px-3.5 py-2 rounded-full text-[10px] font-bold uppercase tracking-[.16em] shadow-lg"
          style={{ backgroundColor: 'var(--card)', color: 'var(--ink-blue)', border: '1px solid var(--outlineVariant)' }}
          title="Preview the Android layout (dev only)"
        >
          <Smartphone className="w-3.5 h-3.5" />
          Android view
        </button>
      )}

      {isOpen && (
        <div
          className="fixed inset-0 z-[60] flex flex-col"
          style={{ backgroundColor: 'color-mix(in srgb, #243F83 55%, transparent)', backdropFilter: 'blur(6px)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Android layout preview"
        >
          <div
            className="shrink-0 flex flex-wrap items-center justify-center gap-2 px-4 py-3"
            style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--outlineVariant)' }}
          >
            <div className="flex items-center gap-2 mr-2">
              <Smartphone className="w-4 h-4" style={{ color: 'var(--ink-blue)' }} />
              <span className="text-[10px] font-bold uppercase tracking-[.18em]" style={{ color: 'var(--ink-blue)' }}>
                Android preview
              </span>
            </div>

            {DEVICES.map(option => (
              <button
                key={option.id}
                type="button"
                onClick={() => setDevice(option)}
                aria-pressed={device.id === option.id}
                className="px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider"
                style={chip(device.id === option.id)}
              >
                {option.label}
              </button>
            ))}

            <span className="mx-1 h-5 w-px" style={{ backgroundColor: 'var(--outlineVariant)' }} aria-hidden="true" />

            <button
              type="button"
              onClick={() => setLandscape(value => !value)}
              aria-pressed={landscape}
              className="px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider"
              style={chip(landscape)}
            >
              Landscape
            </button>

            <span className="mx-1 h-5 w-px" style={{ backgroundColor: 'var(--outlineVariant)' }} aria-hidden="true" />

            <span className="text-[10px] font-semibold tabular-nums px-1" style={{ color: 'var(--onSurfaceVariant)' }}>
              {width} × {height}
            </span>

            <button
              type="button"
              onClick={() => setReloadCount(count => count + 1)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider"
              style={chip(false)}
              title="Reload the preview"
            >
              <RotateCw className="w-3 h-3" />
              Reload
            </button>

            <button
              type="button"
              onClick={() => window.open(src, '_blank', 'width=480,height=1000')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider"
              style={chip(false)}
              title="Open the preview in its own window"
            >
              <ExternalLink className="w-3 h-3" />
              Window
            </button>

            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider"
              style={chip(false)}
              title="Close the preview (Esc)"
            >
              <X className="w-3 h-3" />
              Close
            </button>
          </div>

          <div ref={stageRef} className="flex-1 min-h-0 flex items-center justify-center p-4">
            <div
              className="shrink-0 rounded-[2.5rem] p-2 shadow-2xl"
              style={{ width: width * scale + 16, height: height * scale + 16, backgroundColor: '#25345B' }}
            >
              <div
                className="overflow-hidden rounded-[2rem] bg-white"
                style={{ width: width * scale, height: height * scale }}
              >
                <iframe
                  key={`${device.id}-${landscape}-${reloadCount}`}
                  src={src}
                  title="Spoons and Forks — Android layout preview"
                  className="block border-0 bg-white"
                  style={{ width, height, transform: `scale(${scale})`, transformOrigin: 'top left' }}
                />
              </div>
            </div>
          </div>

          <p
            className="shrink-0 text-center pb-3 text-[10px] tracking-wide"
            style={{ color: 'color-mix(in srgb, #FFFDF7 82%, transparent)' }}
          >
            Dev-only view · the preview runs a second app instance and shares the local database and sync session
          </p>
        </div>
      )}
    </>
  );
}
