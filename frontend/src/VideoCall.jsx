import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { api } from "./lib/api.js";
const ChimeVideoCall = lazy(() => import("./ChimeVideoCall.jsx"));

export default function VideoCall(props) {
  return props.room.provider === "chime"
    ? <Suspense fallback={<div className="empty-state">Cargando sala segura…</div>}><ChimeVideoCall {...props}/></Suspense>
    : <WebRtcVideoCall {...props}/>;
}

function WebRtcVideoCall({ room, user, onEnd, onClosed }) {
  const localVideo = useRef(null);
  const remoteVideo = useRef(null);
  const connection = useRef(null);
  const stream = useRef(null);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  const cursor = useRef(0);
  const pendingIce = useRef([]);
  const [status, setStatus] = useState("Solicitando cámara y micrófono…");
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const isDoctor = user.role === "doctor";

  useEffect(() => {
    let stopped = false;
    let polling = false;
    const send = (type, payload = {}) => api(`/api/consultations/${room.id}/signals`, {
      method: "POST", body: JSON.stringify({ type, payload })
    });
    let pc;
    function attachConnection() {
      pc.onicecandidate = event => { if (event.candidate) send("ice", event.candidate.toJSON()).catch(() => {}); };
      pc.ontrack = event => {
        if (remoteVideo.current) remoteVideo.current.srcObject = event.streams[0];
        setStatus("Conectado con la otra persona");
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "disconnected") setStatus("Conexión interrumpida. Revisa tu conexión a internet e inténtalo nuevamente.");
      };
    }

    async function applyPendingIce() {
      if (!pc.remoteDescription) return;
      for (const candidate of pendingIce.current.splice(0)) await pc.addIceCandidate(candidate).catch(() => {});
    }
    async function handleSignal(signal) {
      if (signal.sender_id === user.id) return;
      if (signal.type === "join" && !isDoctor) {
        await send("join");
      } else if (signal.type === "join" && isDoctor && pc.signalingState === "stable") {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await send("offer", { sdp: offer.sdp, type: offer.type });
      } else if (signal.type === "offer" && !isDoctor) {
        await pc.setRemoteDescription(signal.payload);
        await applyPendingIce();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await send("answer", { sdp: answer.sdp, type: answer.type });
      } else if (signal.type === "answer" && isDoctor && pc.signalingState === "have-local-offer") {
        await pc.setRemoteDescription(signal.payload);
        await applyPendingIce();
      } else if (signal.type === "ice") {
        if (pc.remoteDescription) await pc.addIceCandidate(signal.payload).catch(() => {});
        else pendingIce.current.push(signal.payload);
      }
    }
    async function poll() {
      if (polling || stopped) return;
      polling = true;
      try {
        const signals = await api(`/api/consultations/${room.id}/signals?after=${cursor.current}`);
        for (const signal of signals) {
          cursor.current = Math.max(cursor.current, signal.id);
          await handleSignal(signal);
        }
      } catch (error) {
        if (!stopped && error.message === "La consulta no está activa.") onClosedRef.current();
        else if (!stopped) setStatus("No se pudo mantener la conexión. Inténtalo nuevamente.");
      } finally { polling = false; }
    }
    let timer;
    async function start() {
      try {
        const { iceServers } = await api(`/api/consultations/${room.id}/ice`);
        if (stopped) return;
        pc = new RTCPeerConnection({ iceServers });
        connection.current = pc;
        attachConnection();
        const media = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        if (stopped) { media.getTracks().forEach(track => track.stop()); return; }
        stream.current = media;
        if (localVideo.current) localVideo.current.srcObject = media;
        media.getTracks().forEach(track => pc.addTrack(track, media));
        setStatus("Esperando a la otra persona…");
        const latest = await api(`/api/consultations/${room.id}/signals?latest=1`);
        cursor.current = latest.id;
        await send("join");
        await poll();
        timer = window.setInterval(poll, 1200);
      } catch (error) {
        setStatus(error.name === "NotAllowedError" ? "Permite el uso de cámara y micrófono para entrar a la consulta." : "No se pudo iniciar la videoconsulta. Revisa tu conexión e inténtalo nuevamente.");
      }
    }
    start();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      pc?.close();
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
    };
  }, [room.id, user.id, isDoctor]);

  function toggle(kind) {
    const track = stream.current?.getTracks().find(item => item.kind === kind);
    if (!track) return;
    track.enabled = !track.enabled;
    if (kind === "audio") setMicEnabled(track.enabled);
    else setCameraEnabled(track.enabled);
  }

  return <div className="call-layout">
    <div className="call-videos">
      <div className="call-video"><video ref={remoteVideo} autoPlay playsInline/><span>{isDoctor ? "Paciente" : "Profesional médico"}</span></div>
      <div className="call-video self"><video ref={localVideo} autoPlay playsInline muted/><span>Tú</span></div>
    </div>
    <div className="call-toolbar">
      <span role="status">{status}</span>
      <button type="button" onClick={() => toggle("audio")}>{micEnabled ? "Silenciar" : "Activar micrófono"}</button>
      <button type="button" onClick={() => toggle("video")}>{cameraEnabled ? "Apagar cámara" : "Activar cámara"}</button>
      {isDoctor && <button type="button" className="call-end" onClick={onEnd}>Finalizar consulta</button>}
    </div>
  </div>;
}
