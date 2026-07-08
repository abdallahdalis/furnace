import { useEffect, useRef, useState } from 'react'
import { BrowserCodeReader, BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { Field, Sheet } from '../../components/ui'
import { lookupBarcode, type OffProduct } from '../../lib/offApi'

type Phase =
  | { t: 'scanning' }
  | { t: 'looking'; code: string }
  | { t: 'not-found'; code: string; name?: string }
  | { t: 'offline'; code: string }

/**
 * Barcode capture: live camera scan via zxing (when getUserMedia is available —
 * HTTPS/localhost only) plus an always-present manual numeric entry. Streams
 * are stopped and released on close/unmount.
 */
export default function BarcodeSheet({ onClose, onProduct, onCreateCustom }: {
  onClose: () => void
  onProduct: (p: OffProduct) => void
  onCreateCustom: (name?: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [phase, setPhase] = useState<Phase>({ t: 'scanning' })
  const [camError, setCamError] = useState(false)
  const [session, setSession] = useState(0) // bump to restart the camera
  const [manual, setManual] = useState('')

  const busyRef = useRef(false)

  async function handleCode(code: string) {
    if (busyRef.current) return
    busyRef.current = true
    setPhase({ t: 'looking', code })
    const res = await lookupBarcode(code)
    busyRef.current = false
    if (res.status === 'ok') {
      onProduct(res.product)
      return
    }
    if (res.status === 'not-found') setPhase({ t: 'not-found', code })
    else setPhase({ t: 'offline', code })
  }

  useEffect(() => {
    let alive = true
    let controls: IScannerControls | null = null
    const video = videoRef.current
    if (!video || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCamError(true)
      return
    }
    const reader = new BrowserMultiFormatReader()
    reader
      .decodeFromConstraints({ video: { facingMode: 'environment' } }, video, (result, _err, c) => {
        if (!alive) { c.stop(); return }
        if (result) {
          c.stop()
          void handleCode(result.getText())
        }
      })
      .then((c) => {
        if (!alive) { c.stop(); return }
        controls = c
      })
      .catch(() => { if (alive) setCamError(true) })
    return () => {
      alive = false
      try { controls?.stop() } catch { /* already stopped */ }
      try { BrowserCodeReader.releaseAllStreams() } catch { /* no streams */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])

  const manualDigits = manual.replace(/\D/g, '')
  const looking = phase.t === 'looking'

  return (
    <Sheet open onClose={onClose} title="Scan barcode">
      {!camError ? (
        <div style={{ position: 'relative', marginBottom: 14 }}>
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            style={{
              width: '100%',
              aspectRatio: '4 / 3',
              objectFit: 'cover',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--card-2)',
              border: '1px solid var(--line)',
            }}
          />
          {phase.t === 'scanning' && (
            <div
              className="small dim"
              style={{ position: 'absolute', bottom: 8, left: 0, right: 0, textAlign: 'center', textShadow: '0 1px 4px #000' }}
            >
              Point the camera at the barcode
            </div>
          )}
        </div>
      ) : (
        <div className="small dim" style={{ marginBottom: 14 }}>
          Camera unavailable — scanning needs HTTPS (or localhost) and camera permission.
          Enter the barcode digits below instead.
        </div>
      )}

      {looking && (
        <div className="small dim" style={{ marginBottom: 12 }}>
          Looking up <span className="mono">{phase.code}</span>…
        </div>
      )}

      {phase.t === 'not-found' && (
        <div style={{ marginBottom: 12 }}>
          <div className="small dim" style={{ marginBottom: 10 }}>
            <span className="mono">{phase.code}</span> isn't in Open Food Facts. You can create it as a custom food from the label.
          </div>
          <div className="row">
            <button className="btn" style={{ flex: 1 }} onClick={() => onCreateCustom(phase.name)}>
              Create custom food
            </button>
            <button className="btn" style={{ flex: 1 }} onClick={() => { setPhase({ t: 'scanning' }); setSession((s) => s + 1) }}>
              Scan again
            </button>
          </div>
        </div>
      )}

      {phase.t === 'offline' && (
        <div style={{ marginBottom: 12 }}>
          <div className="small dim" style={{ marginBottom: 10 }}>
            You appear to be offline — barcode lookup needs internet. Enter macros as a custom food, or try again later.
          </div>
          <div className="row">
            <button className="btn" style={{ flex: 1 }} onClick={() => onCreateCustom()}>
              Create custom food
            </button>
            <button className="btn" style={{ flex: 1 }} onClick={() => { void handleCode(phase.code) }}>
              Retry
            </button>
          </div>
        </div>
      )}

      <Field label="Or enter the barcode">
        <div className="row">
          <input
            value={manual}
            inputMode="numeric"
            placeholder="e.g. 049000000450"
            onChange={(e) => setManual(e.target.value)}
            style={{ flex: 1, fontFamily: 'var(--font-mono)' }}
          />
          <button
            className="btn"
            disabled={!manualDigits || looking}
            onClick={() => { void handleCode(manualDigits) }}
          >
            Look up
          </button>
        </div>
      </Field>
    </Sheet>
  )
}
