import { useEffect, useRef, useState } from "react";
import { api } from "./lib/api.js";
import { ConsoleLogger, DefaultDeviceController, DefaultMeetingSession, LogLevel, MeetingSessionConfiguration } from "amazon-chime-sdk-js";

export default function ChimeVideoCall({ room, user, onEnd, onClosed }) {
  const localVideo = useRef(null);
  const remoteVideo = useRef(null);
  const audioOutput = useRef(null);
  const sessionRef = useRef(null);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  const [status, setStatus] = useState("Conectando con la sala segura…");
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const isDoctor = user.role === "doctor";

  useEffect(() => {
    let stopped = false;
    let localTileId;
    let remoteTileId;
    let meetingSession;

    async function join() {
      try {
        const joined = await api(`/api/consultations/${room.id}/join`, { method: "POST" });
        if (stopped) return;
        const logger = new ConsoleLogger("MediCare Chime", LogLevel.WARN);
        const deviceController = new DefaultDeviceController(logger);
        const configuration = new MeetingSessionConfiguration(joined.meeting, joined.attendee);
        meetingSession = new DefaultMeetingSession(configuration, logger, deviceController);
        sessionRef.current = meetingSession;
        const av = meetingSession.audioVideo;
        av.addObserver({
          audioVideoDidStart: () => setStatus("Conectado. Esperando a la otra persona…"),
          audioVideoDidStartConnecting: () => setStatus("Conectando audio y video…"),
          audioVideoDidStop: meetingStatus => {
            setStatus("La sala se cerró o perdió la conexión.");
            if (meetingStatus.isTerminal?.()) onClosedRef.current?.();
          },
          videoTileDidUpdate: tile => {
            if (!tile.tileId || tile.isContent) return;
            if (tile.localTile) {
              localTileId = tile.tileId;
              if (localVideo.current) av.bindVideoElement(tile.tileId, localVideo.current);
            } else {
              remoteTileId = tile.tileId;
              if (remoteVideo.current) av.bindVideoElement(tile.tileId, remoteVideo.current);
              setStatus("Conectado con la otra persona");
            }
          },
          videoTileWasRemoved: tileId => {
            if (tileId === remoteTileId) {
              remoteTileId = undefined;
              setStatus("La otra persona salió de la videoconsulta.");
            }
            if (tileId === localTileId) localTileId = undefined;
          }
        });
        if (audioOutput.current) await av.bindAudioElement(audioOutput.current);
        const audioInputs = await av.listAudioInputDevices();
        if (audioInputs.length) await av.startAudioInput(audioInputs[0]);
        const videoInputs = await av.listVideoInputDevices();
        if (videoInputs.length) await av.startVideoInput(videoInputs[0]);
        if (stopped) return;
        av.start();
        if (videoInputs.length) av.startLocalVideoTile();
        if (!audioInputs.length || !videoInputs.length) setStatus("Conectado. No se detectó cámara o micrófono; revisa los permisos del navegador.");
      } catch (error) {
        if (!stopped) setStatus(error.name === "NotAllowedError" ? "Permite el uso de cámara y micrófono para entrar a la consulta." : "No se pudo conectar con la videoconsulta. Revisa tu conexión e inténtalo de nuevo.");
      }
    }
    join();
    return () => {
      stopped = true;
      meetingSession?.audioVideo.stopLocalVideoTile();
      meetingSession?.audioVideo.stopVideoInput().catch(() => {});
      meetingSession?.audioVideo.stopAudioInput().catch(() => {});
      meetingSession?.audioVideo.stop();
      sessionRef.current = null;
    };
  }, [room.id, user.id]);

  function toggleMic() {
    const av = sessionRef.current?.audioVideo;
    if (!av) return;
    if (micEnabled) av.realtimeMuteLocalAudio();
    else av.realtimeUnmuteLocalAudio();
    setMicEnabled(!micEnabled);
  }
  function toggleCamera() {
    const av = sessionRef.current?.audioVideo;
    if (!av) return;
    if (cameraEnabled) av.stopLocalVideoTile();
    else av.startLocalVideoTile();
    setCameraEnabled(!cameraEnabled);
  }

  return <div className="call-layout">
    <div className="call-videos">
      <div className="call-video"><video ref={remoteVideo} autoPlay playsInline/><span>{isDoctor ? "Paciente" : "Profesional médico"}</span></div>
      <div className="call-video self"><video ref={localVideo} autoPlay playsInline muted/><span>Tú</span></div>
      <audio ref={audioOutput} className="call-audio-output" autoPlay/>
    </div>
    <div className="call-toolbar">
      <span role="status">{status}</span>
      <button type="button" onClick={toggleMic}>{micEnabled ? "Silenciar" : "Activar micrófono"}</button>
      <button type="button" onClick={toggleCamera}>{cameraEnabled ? "Apagar cámara" : "Activar cámara"}</button>
      {isDoctor && <button type="button" className="call-end" onClick={onEnd}>Finalizar consulta</button>}
    </div>
  </div>;
}
