import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera, Flashlight, ImagePlus, Keyboard, Loader2, RefreshCw, ScanBarcode,
  Search, SwitchCamera, X,
} from 'lucide-react';
import type { FoodEntry, MealType } from '../types';
import { validateManualBarcode, type BarcodeProduct } from '../lib/barcode';
import { getBarcodeDecoder, type DecodedBarcode, type LiveScanHandle } from '../lib/barcodeDecode';
import { lookupProductByBarcode, searchProductsByName, OffLookupError } from '../lib/openfoodfacts';
import { getCachedProduct, getCachedProductAt, putCachedProduct } from '../lib/db';
import { ProductConfirm } from './ProductConfirm';

export type BarcodeTab = 'scan' | 'photo' | 'upload' | 'type';

interface BarcodeScannerProps {
  initialTab: BarcodeTab;
  mealType: MealType;
  onLog: (entry: FoodEntry) => void | Promise<void>;
  onClose: () => void;
}

type Screen = 'main' | 'loading' | 'decoded' | 'confirm' | 'notfound' | 'error' | 'manual-entry' | 'search';

const CACHE = { get: getCachedProduct, put: putCachedProduct, cachedAt: getCachedProductAt };

const tabBtn = (active: boolean): React.CSSProperties => ({
  background: active ? 'var(--primary)' : 'transparent',
  color: active ? 'var(--onPrimary)' : 'var(--onSurfaceVariant)',
});

export const BarcodeScanner = ({ initialTab, mealType, onLog, onClose }: BarcodeScannerProps) => {
  const [tab, setTab] = useState<BarcodeTab>(initialTab);
  const [screen, setScreen] = useState<Screen>('main');
  const [product, setProduct] = useState<BarcodeProduct | null>(null);
  const [currentBarcode, setCurrentBarcode] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [decoded, setDecoded] = useState<DecodedBarcode[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [startingCam, setStartingCam] = useState(false);
  const [detected, setDetected] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [torchOk, setTorchOk] = useState(false);
  const [switchOk, setSwitchOk] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<BarcodeProduct[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [scanRunId, setScanRunId] = useState(0);
  // Manual entry form (values are per serving; servings consumed defaults to 1)
  const [mName, setMName] = useState('');
  const [mBrand, setMBrand] = useState('');
  const [mCals, setMCals] = useState('');
  const [mProtein, setMProtein] = useState('');
  const [mCarbs, setMCarbs] = useState('');
  const [mFat, setMFat] = useState('');
  const [mError, setMError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const liveRef = useRef<LiveScanHandle | null>(null);
  const handledRef = useRef<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<string | null>(null);

  const clearPreview = () => {
    if (previewRef.current) { URL.revokeObjectURL(previewRef.current); previewRef.current = null; }
    setPreviewUrl(null);
  };

  const stopLive = useCallback(() => {
    liveRef.current?.stop();
    liveRef.current = null;
    setTorchOn(false);
  }, []);

  const lookup = useCallback(async (code: string) => {
    setCurrentBarcode(code);
    setScreen('loading');
    try {
      const found = await lookupProductByBarcode(code, CACHE);
      setProduct(found);
      setScreen('confirm');
    } catch (e) {
      if (e instanceof OffLookupError && e.kind === 'not_found') {
        setScreen('notfound');
      } else {
        setErrorMsg(e instanceof OffLookupError ? e.message : 'Lookup failed. Check your connection and retry.');
        setScreen('error');
      }
    }
  }, []);

  // Live camera lifecycle: runs only on the scan tab's main screen.
  useEffect(() => {
    if (screen !== 'main' || tab !== 'scan') return;
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    setStartingCam(true);
    setLiveError(null);
    handledRef.current = null;
    getBarcodeDecoder()
      .startLive(video, result => {
        if (handledRef.current === result.text) return;
        handledRef.current = result.text;
        setDetected(true);
        navigator.vibrate?.(80);
        stopLive();
        setTimeout(() => { if (!cancelled) void lookup(result.text); }, 350);
      })
      .then(handle => {
        if (cancelled) { handle.stop(); return; }
        liveRef.current = handle;
        setStartingCam(false);
        const track = (video.srcObject as MediaStream | null)?.getVideoTracks?.()[0] as any;
        if (track?.getCapabilities?.().torch) setTorchOk(true);
        navigator.mediaDevices.enumerateDevices()
          .then(ds => { if (!cancelled && ds.filter(d => d.kind === 'videoinput').length > 1) setSwitchOk(true); })
          .catch(() => {});
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setStartingCam(false);
        const name = e instanceof DOMException ? e.name : '';
        setLiveError(name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access in Settings, or use a photo, upload, or manual entry below.'
          : 'Live camera is not available in this WebView. Use “Take photo”, upload an image, or type the barcode.');
      });
    return () => { cancelled = true; stopLive(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, tab, scanRunId]);

  useEffect(() => () => { stopLive(); clearPreview(); }, [stopLive]);

  const resumeScanning = () => {
    clearPreview();
    setProduct(null);
    setScreen('main');
    setTab('scan');
    setDetected(false);
    setScanRunId(id => id + 1);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    stopLive();
    clearPreview();
    const url = URL.createObjectURL(file);
    previewRef.current = url;
    setPreviewUrl(url);
    setScreen('loading');
    setErrorMsg('');
    try {
      const results = await getBarcodeDecoder().decodeImageFile(file);
      setDecoded(results);
      setScreen('decoded');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'No barcode found in that image.');
      setScreen('error');
    }
  };

  const submitManualBarcode = () => {
    const v = validateManualBarcode(manualInput);
    if (!v.ok) { setManualError(v.error); return; }
    setManualError(null);
    void lookup(v.barcode);
  };

  const submitManualEntry = () => {
    if (!mName.trim()) { setMError('Give the product a name.'); return; }
    const num = (s: string) => { const n = Number(s); return s.trim() && Number.isFinite(n) && n >= 0 ? n : undefined; };
    const calories = num(mCals);
    if (calories === undefined) { setMError('Enter calories for one serving (0 is allowed).'); return; }
    setMError(null);
    setProduct({
      barcode: currentBarcode,
      name: mName.trim(),
      brand: mBrand.trim() || undefined,
      nutrition: { calories, protein: num(mProtein), carbohydrates: num(mCarbs), fat: num(mFat) },
      nutritionBasis: 'serving',
      source: 'manual',
    });
    setScreen('confirm');
  };

  const runSearch = async () => {
    if (!searchQuery.trim() || searching) return;
    setSearching(true);
    try {
      setSearchResults(await searchProductsByName(searchQuery));
    } catch (e) {
      setErrorMsg(e instanceof OffLookupError ? e.message : 'Search failed. Check your connection and retry.');
      setSearchResults(null);
      setScreen('error');
    } finally { setSearching(false); }
  };

  const pickSearchResult = async (p: BarcodeProduct) => {
    await putCachedProduct(p).catch(() => {});
    setProduct(p);
    setCurrentBarcode(p.barcode);
    setScreen('confirm');
  };

  const confirmEntry = async (entry: FoodEntry) => {
    await onLog(entry);
    onClose();
  };

  const inputCls = "w-full px-2.5 py-2 rounded-lg text-sm outline-none tabular-nums";
  const inputStyle: React.CSSProperties = { background: 'var(--card)', border: '1px solid var(--outlineVariant)', color: 'var(--onSurface)' };

  return (
    <div className="fixed inset-0 z-50 flex flex-col" style={{ background: 'var(--card)', color: 'var(--onSurface)' }} role="dialog" aria-label="Barcode scanner">
      <input ref={photoInputRef} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={e => { void handleFile(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={uploadInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/*" className="hidden"
        onChange={e => { void handleFile(e.target.files?.[0]); e.target.value = ''; }} />

      <div className="flex items-center justify-between px-4 py-3 shrink-0" style={{ borderBottom: '1px solid var(--outlineVariant)' }}>
        <span className="font-bold flex items-center gap-2"><ScanBarcode className="w-5 h-5" style={{ color: 'var(--accent)' }} /> Scan barcode</span>
        <button type="button" onClick={onClose} aria-label="Close scanner" className="p-1.5 rounded-md" style={{ color: 'var(--onSurfaceVariant)' }}>
          <X className="w-5 h-5" />
        </button>
      </div>

      {screen === 'loading' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <Loader2 className="w-8 h-8 animate-spin" style={{ color: 'var(--accent)' }} />
          <p className="text-sm" style={{ color: 'var(--onSurfaceVariant)' }}>
            {currentBarcode || decoded.length ? 'Looking up in Open Food Facts…' : 'Reading barcode from image…'}
          </p>
          {previewUrl && <img src={previewUrl} alt="Barcode photo" className="max-h-48 rounded-lg object-contain" style={{ border: '1px solid var(--outlineVariant)' }} />}
        </div>
      )}

      {screen === 'decoded' && (
        <div className="flex-1 flex flex-col items-center gap-3 px-6 py-6 overflow-y-auto">
          {previewUrl && <img src={previewUrl} alt="Barcode photo" className="max-h-56 rounded-lg object-contain" style={{ border: '1px solid var(--outlineVariant)' }} />}
          <p className="text-sm font-bold">Barcode{decoded.length > 1 ? 's' : ''} found</p>
          {decoded.map(d => (
            <button key={`${d.format}-${d.text}`} type="button" onClick={() => void lookup(d.text)}
              className="w-full max-w-sm py-2.5 px-3 rounded-lg tabular-nums text-left"
              style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
              <span className="font-bold">{d.text}</span>
              <span className="block text-[11px] opacity-80">{d.format} — tap to look up</span>
            </button>
          ))}
          <button type="button" onClick={resumeScanning} className="text-sm font-bold" style={{ color: 'var(--accent)' }}>Back to scanner</button>
        </div>
      )}

      {screen === 'confirm' && product && (
        <div className="flex-1 overflow-y-auto mx-auto w-full max-w-lg">
          <ProductConfirm product={product} mealType={mealType} onConfirm={confirmEntry} onScanAnother={resumeScanning} />
        </div>
      )}

      {screen === 'notfound' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center overflow-y-auto py-6">
          <p className="font-bold">Product not found in Open Food Facts.</p>
          <p className="text-xs tabular-nums" style={{ color: 'var(--onSurfaceVariant)' }}>{currentBarcode}</p>
          <div className="w-full max-w-sm space-y-2 mt-2">
            <button type="button" onClick={resumeScanning} className="w-full py-2.5 rounded-lg font-bold text-sm flex items-center justify-center gap-2" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
              <RefreshCw className="w-4 h-4" /> Retry scanning
            </button>
            <button type="button" onClick={() => { setManualInput(currentBarcode); setManualError(null); setScreen('main'); setTab('type'); }} className="w-full py-2.5 rounded-lg font-bold text-sm" style={{ border: '1px solid var(--outlineVariant)' }}>
              Enter barcode manually
            </button>
            <button type="button" onClick={() => { setSearchResults(null); setScreen('search'); }} className="w-full py-2.5 rounded-lg font-bold text-sm flex items-center justify-center gap-2" style={{ border: '1px solid var(--outlineVariant)' }}>
              <Search className="w-4 h-4" /> Search by name
            </button>
            <button type="button" onClick={() => setScreen('manual-entry')} className="w-full py-2.5 rounded-lg font-bold text-sm" style={{ border: '1px solid var(--outlineVariant)' }}>
              Create manual product entry
            </button>
          </div>
        </div>
      )}

      {screen === 'error' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center overflow-y-auto py-6">
          {previewUrl && <img src={previewUrl} alt="Barcode photo" className="max-h-48 rounded-lg object-contain" style={{ border: '1px solid var(--outlineVariant)' }} />}
          <p className="text-sm" style={{ color: 'var(--error)' }}>{errorMsg}</p>
          <div className="w-full max-w-sm space-y-2">
            {currentBarcode && (
              <button type="button" onClick={() => void lookup(currentBarcode)} className="w-full py-2.5 rounded-lg font-bold text-sm" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>Retry lookup</button>
            )}
            <button type="button" onClick={() => photoInputRef.current?.click()} className="w-full py-2.5 rounded-lg font-bold text-sm flex items-center justify-center gap-2" style={{ border: '1px solid var(--outlineVariant)' }}>
              <Camera className="w-4 h-4" /> Take another photo
            </button>
            <button type="button" onClick={resumeScanning} className="w-full py-2.5 rounded-lg font-bold text-sm" style={{ border: '1px solid var(--outlineVariant)' }}>Back to scanner</button>
          </div>
        </div>
      )}

      {screen === 'manual-entry' && (
        <div className="flex-1 overflow-y-auto px-4 py-4 mx-auto w-full max-w-lg space-y-3">
          <p className="font-bold">Manual product entry</p>
          <p className="text-xs" style={{ color: 'var(--onSurfaceVariant)' }}>
            Values are per serving. Marked “entered by you” in the log — nothing is looked up or invented.
          </p>
          <div><label className="text-[10px] uppercase tracking-[.14em] font-bold" style={{ color: 'var(--onSurfaceVariant)' }}>Product name *</label>
            <input className={inputCls} style={inputStyle} value={mName} onChange={e => setMName(e.target.value)} placeholder="e.g. Potato chips" /></div>
          <div><label className="text-[10px] uppercase tracking-[.14em] font-bold" style={{ color: 'var(--onSurfaceVariant)' }}>Brand</label>
            <input className={inputCls} style={inputStyle} value={mBrand} onChange={e => setMBrand(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-2">
            {([['Calories (kcal) *', mCals, setMCals], ['Protein (g)', mProtein, setMProtein], ['Carbs (g)', mCarbs, setMCarbs], ['Fat (g)', mFat, setMFat]] as [string, string, (v: string) => void][]).map(([label, val, set]) => (
              <div key={label}><label className="text-[10px] uppercase tracking-[.14em] font-bold" style={{ color: 'var(--onSurfaceVariant)' }}>{label}</label>
                <input className={inputCls} style={inputStyle} type="number" inputMode="decimal" min="0" step="any" value={val} onChange={e => set(e.target.value)} /></div>
            ))}
          </div>
          {mError && <p className="text-xs" style={{ color: 'var(--error)' }}>{mError}</p>}
          <button type="button" onClick={submitManualEntry} className="w-full py-2.5 rounded-lg font-bold text-sm" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
            Continue — set quantity eaten
          </button>
          <button type="button" onClick={() => setScreen('notfound')} className="w-full text-sm font-bold" style={{ color: 'var(--accent)' }}>Back</button>
        </div>
      )}

      {screen === 'search' && (
        <div className="flex-1 overflow-y-auto px-4 py-4 mx-auto w-full max-w-lg space-y-3">
          <p className="font-bold">Search Open Food Facts by name</p>
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void runSearch(); }}>
            <input className={inputCls} style={inputStyle} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="e.g. olive oil" />
            <button type="submit" disabled={searching || !searchQuery.trim()} className="px-3 rounded-lg font-bold text-sm disabled:opacity-50 flex items-center gap-1.5" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
              {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Search
            </button>
          </form>
          {searchResults !== null && searchResults.length === 0 && (
            <p className="text-sm" style={{ color: 'var(--onSurfaceVariant)' }}>No matches. Try fewer words, or create a manual entry.</p>
          )}
          <div className="space-y-2">
            {searchResults?.map(p => (
              <button key={p.barcode} type="button" onClick={() => void pickSearchResult(p)}
                className="w-full flex items-center gap-3 p-2 rounded-lg text-left" style={{ border: '1px solid var(--outlineVariant)', background: 'var(--card)' }}>
                {p.imageUrl && <img src={p.imageUrl} alt="" className="w-10 h-10 object-contain rounded shrink-0" />}
                <span className="min-w-0">
                  <span className="block font-bold text-sm truncate">{p.name}</span>
                  <span className="block text-[11px] tabular-nums" style={{ color: 'var(--onSurfaceVariant)' }}>{p.brand ?? ''} · {p.barcode}</span>
                </span>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setScreen('manual-entry')} className="w-full py-2.5 rounded-lg font-bold text-sm" style={{ border: '1px solid var(--outlineVariant)' }}>
            Create manual product entry
          </button>
          <button type="button" onClick={() => setScreen('notfound')} className="w-full text-sm font-bold" style={{ color: 'var(--accent)' }}>Back</button>
        </div>
      )}

      {screen === 'main' && tab === 'scan' && (
        <div className="flex-1 flex flex-col items-center gap-3 px-4 py-4 overflow-y-auto">
          <div className="relative w-full max-w-md aspect-[4/3] rounded-xl overflow-hidden bg-black shrink-0" style={{ border: `2px solid ${detected ? 'var(--citrus)' : 'var(--outlineVariant)'}` }}>
            <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[70%] h-[42%] pointer-events-none">
              {(['left-0 top-0 border-l-4 border-t-4 rounded-tl-lg', 'right-0 top-0 border-r-4 border-t-4 rounded-tr-lg', 'left-0 bottom-0 border-l-4 border-b-4 rounded-bl-lg', 'right-0 bottom-0 border-r-4 border-b-4 rounded-br-lg'] as const).map(pos => (
                <span key={pos} className={`absolute w-8 h-8 ${pos}`} style={{ borderColor: detected ? 'var(--citrus)' : 'var(--onPrimary)' }} />
              ))}
            </div>
            {startingCam && (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--onPrimary)' }}>
                <Loader2 className="w-5 h-5 animate-spin" /> Starting camera…
              </div>
            )}
          </div>
          {liveError ? (
            <div className="w-full max-w-md space-y-2 text-center">
              <p className="text-sm" style={{ color: 'var(--error)' }}>{liveError}</p>
              <div className="flex gap-2 justify-center">
                <button type="button" onClick={() => photoInputRef.current?.click()} className="px-3 py-2 rounded-lg font-bold text-sm flex items-center gap-1.5" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}><Camera className="w-4 h-4" /> Take photo</button>
                <button type="button" onClick={() => uploadInputRef.current?.click()} className="px-3 py-2 rounded-lg font-bold text-sm" style={{ border: '1px solid var(--outlineVariant)' }}>Upload image</button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-center" style={{ color: 'var(--onSurfaceVariant)' }}>
              {detected ? 'Barcode detected!' : 'Point at a barcode — EAN-13, UPC and Code 128 work best in good light.'}
            </p>
          )}
          <div className="flex gap-2">
            {torchOk && (
              <button type="button" aria-pressed={torchOn}
                onClick={async () => { const ok = await liveRef.current?.setTorch(!torchOn); if (ok) setTorchOn(v => !v); }}
                className="px-3 py-2 rounded-lg font-bold text-sm flex items-center gap-1.5" style={{ border: '1px solid var(--outlineVariant)', color: torchOn ? 'var(--accent)' : 'inherit' }}>
                <Flashlight className="w-4 h-4" /> Torch
              </button>
            )}
            {switchOk && (
              <button type="button" onClick={async () => { const ok = await liveRef.current?.switchCamera(); if (!ok) setSwitchOk(false); }}
                className="px-3 py-2 rounded-lg font-bold text-sm flex items-center gap-1.5" style={{ border: '1px solid var(--outlineVariant)' }}>
                <SwitchCamera className="w-4 h-4" /> Switch camera
              </button>
            )}
          </div>
          <p className="text-[11px] text-center max-w-md" style={{ color: 'var(--onSurfaceVariant)' }}>
            The camera is used only to read the barcode on this device. Photos are decoded locally and never uploaded.
          </p>
        </div>
      )}

      {screen === 'main' && (tab === 'photo' || tab === 'upload') && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-sm max-w-sm" style={{ color: 'var(--onSurfaceVariant)' }}>
            {tab === 'photo'
              ? 'Take a photo of the barcode. You can retake it in the camera app before confirming.'
              : 'Pick a barcode image from your gallery (JPEG, PNG or WebP). It is decoded on this device — never uploaded.'}
          </p>
          <button type="button" onClick={() => (tab === 'photo' ? photoInputRef : uploadInputRef).current?.click()}
            className="px-4 py-2.5 rounded-lg font-bold text-sm flex items-center gap-2" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
            {tab === 'photo' ? <><Camera className="w-4 h-4" /> Take barcode photo</> : <><ImagePlus className="w-4 h-4" /> Choose image</>}
          </button>
        </div>
      )}

      {screen === 'main' && tab === 'type' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6">
          <form className="w-full max-w-sm space-y-2" onSubmit={e => { e.preventDefault(); submitManualBarcode(); }}>
            <label className="text-[10px] uppercase tracking-[.14em] font-bold" style={{ color: 'var(--onSurfaceVariant)' }} htmlFor="manual-barcode">
              Barcode number (under the bars)
            </label>
            <input id="manual-barcode" className={inputCls} style={inputStyle} inputMode="numeric" autoFocus
              value={manualInput} onChange={e => setManualInput(e.target.value)} placeholder="e.g. 3017620422003" />
            {manualError && <p className="text-xs" style={{ color: 'var(--error)' }}>{manualError}</p>}
            <button type="submit" className="w-full py-2.5 rounded-lg font-bold text-sm" style={{ background: 'var(--primary)', color: 'var(--onPrimary)' }}>
              Look up product
            </button>
          </form>
          <button type="button" onClick={() => { setSearchResults(null); setScreen('search'); }} className="text-sm font-bold flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
            <Search className="w-4 h-4" /> Search by name instead
          </button>
        </div>
      )}

      <div className="flex shrink-0" style={{ borderTop: '1px solid var(--outlineVariant)' }} role="tablist" aria-label="Barcode input method">
        {([
          ['scan', <ScanBarcode key="i" className="w-4 h-4" />, 'Scan'],
          ['photo', <Camera key="i" className="w-4 h-4" />, 'Photo'],
          ['upload', <ImagePlus key="i" className="w-4 h-4" />, 'Upload'],
          ['type', <Keyboard key="i" className="w-4 h-4" />, 'Type'],
        ] as [BarcodeTab, React.ReactNode, string][]).map(([value, icon, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value}
            onClick={() => { setTab(value); if (screen !== 'main') { setScreen('main'); setDetected(false); } }}
            className="flex-1 py-2.5 text-[11px] font-bold uppercase tracking-wider flex flex-col items-center gap-0.5"
            style={tabBtn(tab === value)}>
            {icon}{label}
          </button>
        ))}
      </div>
    </div>
  );
};
