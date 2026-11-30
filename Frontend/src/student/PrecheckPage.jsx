import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision'
import api, { errorMessage } from '../api/client'
import { useStudentAuth } from '../auth/StudentAuth'
import { openCamera } from '../proctoring/ProctoringProvider'
import { ErrorBox, Spinner } from '../ui/kit'

// Short, simple rules for young students. The full explanation is under "Read more".
const RULES = [
  ['bi-person-fill', 'Sit alone in front of the camera.'],
  ['bi-window-stack', 'Stay on this page. Do not open other tabs or apps.'],
  ['bi-arrows-fullscreen', 'Keep the screen full (fullscreen).'],
  ['bi-clipboard-x', 'No copy, paste or help from others.'],
  ['bi-skip-forward-fill', '"Next" skips a question. "Skip" ends the whole game.'],
]

/**
 * Shown after sign-in and before the dashboard: explains monitoring, asks for explicit consent,
 * and checks that the device can actually run the competition. The camera is only switched on
 * after the student presses the button that says so.
 */
export default function PrecheckPage() {
  const navigate = useNavigate()
  const { logout } = useStudentAuth()
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [terms, setTerms] = useState(false)
  const [evidence, setEvidence] = useState(false)
  const [video, setVideo] = useState(false)
  const [cam, setCam] = useState({ state: 'idle', detail: 'Not checked yet' })
  const [faces, setFaces] = useState(null)
  const [busy, setBusy] = useState(false)
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  useEffect(() => {
    api.get('/proctoring/status').then(({ data }) => {
      setStatus(data)
      if (!data.proctoringRequired) {
        // Nothing to consent to or check: record acceptance of the rules page only when asked.
        setCam({ state: 'ok', detail: 'Not required for this competition' })
      }
    }).catch(setError)
    return () => streamRef.current?.getTracks().forEach((t) => t.stop())
  }, [])

  const testCamera = useCallback(async () => {
    setCam({ state: 'pending', detail: 'Waiting for permission…' })
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop())
      const stream = await openCamera()
      streamRef.current = stream
      videoRef.current.srcObject = stream
      await videoRef.current.play()
      setCam({ state: 'pending', detail: 'Loading face detection…' })
      const vision = await FilesetResolver.forVisionTasks('/mediapipe-wasm')
      const detector = await FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath: '/models/blaze_face_short_range.tflite' }, runningMode: 'VIDEO',
      })
      let seen = 0
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 300))
        const count = detector.detectForVideo(videoRef.current, performance.now()).detections.length
        setFaces(count)
        seen = count === 1 ? seen + 1 : 0
        if (seen >= 3) break
      }
      detector.close()
      setCam(seen >= 3
        ? { state: 'ok', detail: 'Camera works and you are clearly visible.' }
        : { state: 'fail', detail: 'We could not see exactly one face. Sit facing the camera in good light, alone, and test again.' })
    } catch (e) {
      setCam({
        state: 'fail',
        detail: e?.name === 'NotAllowedError' ? 'Camera permission was denied. Allow it in the browser address bar, then test again.'
          : e?.name === 'NotFoundError' ? 'No camera was found on this device.'
            : 'The camera could not be started on this device.',
      })
    }
  }, [])

  if (error) return <div className="container py-5"><ErrorBox error={error} onRetry={() => window.location.reload()} /></div>
  if (!status) return <Spinner full label="Preparing your security check…" />

  const cameraNeeded = status.proctoringRequired && status.cameraRequired
  const fullscreenOk = !status.fullscreenRequired || (!!document.documentElement.requestFullscreen && document.fullscreenEnabled !== false)
  const online = navigator.onLine
  const canContinue = terms && online && (!cameraNeeded || cam.state === 'ok') && (!status.evidenceCaptureEnabled || !cameraNeeded || evidence)

  const proceed = async () => {
    setBusy(true)
    try {
      await api.post('/proctoring/consent', { acceptTerms: true, acceptEvidenceCapture: evidence, acceptVideoCapture: video })
      streamRef.current?.getTracks().forEach((t) => t.stop())
      // The monitoring provider mounts with the dashboard and reads the consent just saved.
      navigate('/dashboard', { replace: true })
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  const step = (n, title) => (
    <h2 className="h5 fw-bold d-flex align-items-center gap-2 mb-3">
      <span className="badge rounded-circle text-bg-success d-inline-flex align-items-center justify-content-center" style={{ width: 30, height: 30 }}>{n}</span>{title}
    </h2>
  )

  return (
    <div className="container py-3 py-md-4 fade-in" style={{ maxWidth: 600 }}>
      <div className="d-flex justify-content-between align-items-center mb-3">
        <h1 className="h4 fw-bold m-0">Before you start</h1>
        <button className="btn btn-sm btn-outline-secondary" onClick={() => logout().then(() => navigate('/'))}>Sign out</button>
      </div>

      {!online && <div className="alert alert-danger">You are offline. Connect to the internet to continue.</div>}
      {!fullscreenOk && <div className="alert alert-warning small">This browser cannot go fullscreen. You can still continue.</div>}

      <div className="card border-0 shadow-sm rounded-4 mb-3"><div className="card-body p-4">
        {step(1, 'Rules')}
        <ul className="list-unstyled mb-2">
          {RULES.map(([icon, text]) => (
            <li key={text} className="d-flex align-items-center gap-3 mb-2 fs-6">
              <i className={`bi ${icon} fs-4 text-success`} aria-hidden="true" /><span>{text}</span>
            </li>
          ))}
        </ul>
        {status.proctoringRequired && (
          <details className="small mt-2">
            <summary className="text-primary" style={{ cursor: 'pointer' }}>Read more about the camera and monitoring</summary>
            <ul className="ps-3 mt-2 mb-0 text-secondary">
              {cameraNeeded && <li>The camera stays on while you play. It only checks that one person is in front of it. It does not know who you are, and the video is not sent anywhere.</li>}
              <li>If a rule is broken, the time is noted.</li>
              {status.evidenceCaptureEnabled && cameraNeeded && (
                <li>If you agree below, one photo{status.videoEvidenceEnabled ? ` (and, if you also agree, a ${status.videoClipSeconds}-second video)` : ''} may be saved at that moment.</li>
              )}
              {status.evidenceCaptureEnabled && <li>Only the competition team can see these, and they are deleted after {status.evidenceRetentionDays} days.</li>}
              <li>A person checks every serious case. You can always ask for a review.</li>
            </ul>
          </details>
        )}
        <a className="small d-inline-block mt-2" href="/Competition.pdf" target="_blank" rel="noopener noreferrer">
          <i className="bi bi-file-earmark-pdf me-1" aria-hidden="true" />See the picture guide
        </a>
      </div></div>

      {cameraNeeded && (
        <div className="card border-0 shadow-sm rounded-4 mb-3"><div className="card-body p-4 text-center">
          <div className="text-start">{step(2, 'Camera check')}</div>
          <div className="ratio ratio-4x3 bg-dark rounded-3 overflow-hidden mb-3 mx-auto" style={{ maxWidth: 300 }}>
            <video ref={videoRef} muted playsInline style={{ transform: 'scaleX(-1)', objectFit: 'cover' }} aria-label="Camera preview" />
          </div>
          {cam.state === 'ok' && <div className="alert alert-success py-2"><i className="bi bi-check-circle-fill me-2" aria-hidden="true" />Camera is working. We can see you.</div>}
          {cam.state === 'fail' && <div className="alert alert-danger py-2 small">{cam.detail}</div>}
          {cam.state === 'pending' && <div className="text-secondary small mb-2">{cam.detail}</div>}
          {cam.state !== 'ok' && (
            <button className="btn btn-success btn-lg rounded-pill px-4" onClick={testCamera} disabled={cam.state === 'pending'}>
              <i className="bi bi-camera-video-fill me-2" aria-hidden="true" />{cam.state === 'idle' ? 'Check my camera' : 'Try again'}
            </button>
          )}
          {faces != null && cam.state !== 'ok' && <div className="small text-secondary mt-2">People seen: {faces}</div>}
        </div></div>
      )}

      <div className="card border-0 shadow-sm rounded-4"><div className="card-body p-4">
        {step(cameraNeeded ? 3 : 2, 'I agree')}
        <label className="d-flex gap-3 align-items-start mb-3 fs-6" style={{ cursor: 'pointer' }}>
          <input type="checkbox" className="form-check-input mt-1 flex-shrink-0" style={{ width: 24, height: 24 }} checked={terms}
            onChange={(e) => {
              setTerms(e.target.checked)
              // For young students the photo consent is part of the same promise when the camera is used.
              if (status.evidenceCaptureEnabled && cameraNeeded) { setEvidence(e.target.checked); if (!e.target.checked) setVideo(false) }
            }} />
          <span>
            I will follow the rules{cameraNeeded ? ' and keep my camera on' : ''}.
            {status.evidenceCaptureEnabled && cameraNeeded && ' A photo may be taken if a rule is broken.'}
          </span>
        </label>
        {status.videoEvidenceEnabled && cameraNeeded && (
          <label className="d-flex gap-3 align-items-start mb-3 small text-secondary" style={{ cursor: 'pointer' }}>
            <input type="checkbox" className="form-check-input mt-0 flex-shrink-0" style={{ width: 20, height: 20 }} checked={video} disabled={!evidence}
              onChange={(e) => setVideo(e.target.checked)} />
            <span>Optional: a short video ({status.videoClipSeconds} seconds) may also be saved.</span>
          </label>
        )}
        <button className="btn btn-success btn-lg w-100 rounded-pill py-3 fs-5" disabled={!canContinue || busy} onClick={proceed}>
          {busy && <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />}Start
        </button>
        {!canContinue && (
          <div className="form-text text-center mt-2">
            {cameraNeeded && cam.state !== 'ok' ? 'First check your camera, then tick the box.' : 'Tick the box to start.'}
          </div>
        )}
      </div></div>
    </div>
  )
}
