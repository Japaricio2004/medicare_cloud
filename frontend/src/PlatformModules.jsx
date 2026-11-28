import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Bell, Check, Clock3, Download, FileText, LockKeyhole, RefreshCw, ShieldCheck, UploadCloud, X } from "lucide-react";
import { api, formatDate, roleLabel } from "./lib/api.js";

const auditLabels = {
  "auth.login": "Inicio de sesión",
  "auth.login_failed": "Intento de inicio fallido",
  "auth.login_mfa": "Inicio de sesión verificado",
  "auth.login_mfa_recovery": "Inicio de sesión con código de recuperación",
  "auth.mfa_failed": "Código de seguridad incorrecto",
  "auth.mfa_challenge": "Verificación de seguridad solicitada",
  "auth.register": "Registro de paciente",
  "appointment.created": "Cita solicitada",
  "appointment.scheduled": "Cita programada",
  "appointment.confirmed": "Cita confirmada",
  "appointment.cancelled": "Cita cancelada",
  "appointment.completed": "Cita completada",
  "appointment.list_access": "Consulta de agenda/citas",
  "triage.submitted": "Orientación enviada",
  "triage.reviewed": "Orientación revisada",
  "triage.list_access": "Consulta de triajes",
  "clinical_record.draft_saved": "Borrador de atención guardado",
  "clinical_record.published": "Resumen de atención compartido",
  "clinical_record.list_access": "Consulta del historial de atención",
  "consultation.started": "Videoconsulta iniciada",
  "consultation.completed": "Videoconsulta finalizada",
  "consultation.list_access": "Consulta de videoconsultas",
  "consultation.joined": "Ingreso a sala virtual",
  "user.created": "Cuenta creada",
  "user.updated": "Perfil actualizado",
  "user.role_changed": "Tipo de cuenta actualizado",
  "user.directory_access": "Consulta del directorio",
  "user.activated": "Cuenta habilitada",
  "user.deactivated": "Cuenta suspendida",
  "document.uploaded": "Documento cargado",
  "document.list_access": "Consulta de documentos",
  "document.downloaded": "Descarga de documento",
  "operations.view": "Consulta de operaciones",
  "audit.view": "Consulta de actividad",
  "security.mfa_setup_started": "Configuración de verificación adicional iniciada",
  "security.mfa_enabled": "Verificación adicional activada",
  "security.mfa_disabled": "Verificación adicional desactivada"
};

const serviceLabels = {
  configured: "Configurado",
  needs_setup: "Pendiente",
  not_connected: "Pendiente",
  ok: "Disponible",
  error: "Con dificultades"
};

const documentCategories = [
  ["medical_record", "Historia o informe"],
  ["prescription", "Receta"],
  ["lab_result", "Resultado de laboratorio"],
  ["imaging", "Imagen médica"],
  ["other", "Otro documento"]
];

const auditEntityLabels = {
  auth: "Cuenta",
  appointment: "Cita",
  triage: "Orientación",
  consultation: "Videoconsulta",
  user: "Usuario",
  medical_document: "Documento clínico",
  clinical_record: "Resumen de atención",
  operations: "Operaciones",
  audit: "Actividad"
};

const operationServiceCopy = {
  video: { name: "Videoconsultas", detail: "Salas para atención médica en línea." },
  documents: { name: "Documentos clínicos", detail: "Carga y consulta de documentos médicos." },
  his: { name: "Historial clínico", detail: "Conexión con los registros de la clínica." },
  pacs: { name: "Imágenes médicas", detail: "Consulta de estudios de diagnóstico por imágenes." },
  backup: { name: "Respaldo de información", detail: "Copias de seguridad de la información clínica." },
  mfa: { name: "Verificación de cuenta", detail: "Protección adicional al iniciar sesión." }
};

function friendlyDocumentError(message, fallback) {
  const text = String(message || "");
  if (/AWS|S3|bucket|CORS|IAM|AccessDenied|Forbidden|Signature|failed to fetch|fetch failed|ECONN|almacenamiento clínico/i.test(text)) return fallback;
  return text || fallback;
}

function friendlySecurityError(message, fallback) {
  const text = String(message || "");
  if (/TOTP|AES-256|PostgreSQL|ECONN|mfa_|decrypt|database|internal server|\b500\b/i.test(text)) return fallback;
  return text.replace(/\bMFA\b/gi, "verificación adicional") || fallback;
}
export function NotificationCenter({ onNavigate }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const load = async () => {
    setLoading(true);
    try {
      const result = await api("/api/notifications");
      setItems(result.items || []);
      setUnreadCount(result.unreadCount || 0);
    } catch { /* El resto de la plataforma sigue disponible si no se cargan avisos. */ }
    finally { setLoading(false); }
  };
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 45000);
    return () => window.clearInterval(timer);
  }, []);

  async function openNotification(item) {
    if (!item.read_at) {
      try { await api(`/api/notifications/${item.id}/read`, { method: "PATCH" }); } catch { /* se conserva el aviso visible */ }
      setItems(current => current.map(entry => entry.id === item.id ? { ...entry, read_at: new Date().toISOString() } : entry));
      setUnreadCount(count => Math.max(0, count - 1));
    }
    const view = ({ appointment: "appointments", triage: "triage", consultation: "consultations", medical_document: "documents", clinical_record: "clinical-records" })[item.entity];
    setOpen(false);
    if (view) onNavigate(view);
  }

  async function markAllRead() {
    try {
      await api("/api/notifications/read-all", { method: "PATCH" });
      setItems(current => current.map(item => ({ ...item, read_at: item.read_at || new Date().toISOString() })));
      setUnreadCount(0);
    } catch { /* los avisos se pueden volver a cargar */ }
  }

  return <div className="notification-center">
    <button className="icon-button notification-trigger" aria-label={`Notificaciones${unreadCount ? `, ${unreadCount} sin leer` : ""}`} aria-expanded={open} onClick={() => { setOpen(value => !value); if (!open) load(); }}>
      <Bell size={19}/>{unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
    </button>
    {open && <section className="notification-popover" aria-label="Notificaciones">
      <div className="notification-popover-head"><div><strong>Notificaciones</strong><small>{unreadCount ? `${unreadCount} sin leer` : "Todo al día"}</small></div><div className="notification-popover-actions"><button title="Actualizar" onClick={load}><RefreshCw size={15}/></button><button title="Cerrar" onClick={() => setOpen(false)}><X size={16}/></button></div></div>
      {unreadCount > 0 && <button className="notification-mark-all" onClick={markAllRead}>Marcar todas como leídas</button>}
      <div className="notification-list">{loading && !items.length ? <div className="notification-empty">Cargando avisos…</div> : items.length ? items.map(item => <button key={item.id} className={`notification-item ${item.read_at ? "" : "unread"}`} onClick={() => openNotification(item)}><span className="notification-item-icon"><Bell size={15}/></span><span className="notification-item-copy"><strong>{item.title}</strong><small>{item.body}</small><time><Clock3 size={12}/>{formatDate(item.created_at)}</time></span>{!item.read_at && <i/>}</button>) : <div className="notification-empty"><Check size={20}/><strong>Sin notificaciones</strong><span>Las novedades de tu atención aparecerán aquí.</span></div>}</div>
    </section>}
  </div>;
}

export function AuditTrail({ notify }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");
  async function load() {
    setLoading(true);
    try { setLogs(await api("/api/audit")); setError(""); }
    catch { const message = "No se pudo cargar el registro de actividad."; setError(message); notify(message, "error"); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  const visible = useMemo(() => logs.filter(item => filter === "all" || item.action.startsWith(filter)), [logs, filter]);
  return <div className="page-content platform-page">
    <div className="page-title-row"><div><div className="page-kicker">ACTIVIDAD DE LA PLATAFORMA</div><h1>Registro de actividad</h1><p>Actividad de cuentas y acciones relevantes registradas en la plataforma.</p></div><button className="secondary-button" onClick={load} disabled={loading}><RefreshCw size={15}/> Actualizar</button></div>
    <section className="panel table-panel platform-panel"><div className="panel-heading table-heading"><div><h2>Registro de actividad</h2><p>Últimos 200 eventos · visible solo para administración</p></div><select className="filter-select" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">Todas las actividades</option><option value="auth.">Accesos</option><option value="appointment.">Citas</option><option value="triage.">Triajes</option><option value="consultation.">Videoconsultas</option><option value="user.">Usuarios</option><option value="security.">Seguridad</option><option value="document.">Documentos</option></select></div>
      {loading ? <div className="empty-state">Cargando actividad…</div> : error ? <div className="empty-state"><ShieldCheck size={22}/><strong>No se pudo cargar el registro</strong><span>Comprueba la conexión y vuelve a actualizar.</span></div> : visible.length ? <div className="table-scroll mobile-card-list"><table className="audit-table responsive-table"><thead><tr><th>FECHA Y HORA</th><th>PERSONA</th><th>ACCIÓN</th><th>ÁREA</th></tr></thead><tbody>{visible.map(item => <tr key={item.id}><td data-label="Fecha y hora"><strong>{formatDate(item.created_at)}</strong></td><td data-label="Persona"><strong>{item.actor_name || "Intento no autenticado"}</strong><small>{item.actor_email || roleLabel(item.actor_role) || "Acceso"}</small></td><td data-label="Acción">{auditLabels[item.action] || "Actividad registrada"}</td><td data-label="Área">{auditEntityLabels[item.entity] || "—"}</td></tr>)}</tbody></table></div> : <div className="empty-state"><Activity size={24}/><strong>No hay eventos para este filtro</strong><span>Las acciones futuras se registrarán aquí.</span></div>}
    </section>
    <div className="platform-note"><ShieldCheck size={17}/><span>Aquí puedes revisar quién realizó cada acción y cuándo. No se muestran contraseñas ni el contenido de las consultas.</span></div>
  </div>;
}

export function OperationsDashboard({ notify }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  async function load() {
    setLoading(true);
    try { setData(await api("/api/operations")); setError(""); }
    catch {
      const message = "No se pudo consultar el estado de la plataforma. Inténtalo nuevamente.";
      setError(message);
      notify(message, "error");
    }
    finally { setLoading(false); }
  }
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 60000);
    return () => window.clearInterval(timer);
  }, []);
  const services = data?.services || [];
  return <div className="page-content platform-page">
    <div className="page-title-row"><div><div className="page-kicker">ESTADO DE LA PLATAFORMA</div><h1>Operaciones</h1><p>Consulta si las funciones de atención están disponibles.</p></div><button className="secondary-button" onClick={load} disabled={loading}><RefreshCw size={15}/> Actualizar</button></div>
    {error ? <section className="panel platform-panel"><div className="empty-state"><Activity size={25}/><strong>No se pudo consultar el estado</strong><span>{error}</span></div></section> : <>
      <div className="operations-summary">
        <article className="panel operation-summary-card"><span className={"operation-summary-icon " + (data?.api?.status === "ok" ? "status-ok" : "status-error")}><Activity size={20}/></span><div><small>Plataforma</small><strong>{data?.api?.status === "ok" ? "Funcionando" : data?.api ? "Con dificultades" : "Consultando…"}</strong><span>{data?.api ? "En línea hace " + Math.floor(data.api.uptimeSeconds / 60) + " min" : ""}</span></div></article>
        <article className="panel operation-summary-card"><span className={"operation-summary-icon " + (data?.database?.status === "ok" ? "status-ok" : "status-error")}><ShieldCheck size={20}/></span><div><small>Datos de atención</small><strong>{data?.database ? (data.database.status === "ok" ? "Disponibles" : "Con dificultades") : "Consultando…"}</strong><span>Pacientes, citas e historiales</span></div></article>
        <article className="panel operation-summary-card"><span className="operation-summary-icon status-info"><Clock3 size={20}/></span><div><small>Última revisión</small><strong>{data?.checkedAt ? formatDate(data.checkedAt) : "Consultando…"}</strong><span>Se actualiza automáticamente cada minuto</span></div></article>
      </div>
      <section className="panel platform-panel service-panel"><div className="panel-heading"><div><h2>Disponibilidad de servicios</h2><p>Estado de las funciones que utiliza el equipo de atención.</p></div><span className="soft-pill"><Clock3 size={14}/>{data?.checkedAt ? formatDate(data.checkedAt) : ""}</span></div>
        {loading && !services.length ? <div className="empty-state">Consultando servicios…</div> : <div className="service-status-list">{services.map(service => {
          const copy = operationServiceCopy[service.id] || { name: "Servicio de atención", detail: "Consulta el estado de esta función." };
          const detail = service.id === "documents" && service.status !== "configured" ? "La carga aún no está disponible." : service.id === "mfa" && service.status !== "configured" ? "Aún no está activada en todas las cuentas." : copy.detail;
          const status = service.id === "mfa" && service.status === "configured" ? "Activa en todas las cuentas" : serviceLabels[service.status] || "En revisión";
          return <article className={"service-status-row"} key={service.id}><span className={"service-status-dot service-" + service.status}/><div><strong>{copy.name}</strong><small>{detail}</small></div><span className={"service-status-pill service-" + service.status}>{status}</span></article>;
        })}</div>}
      </section>
    </>}
  </div>;
}
export function MedicalDocuments({ user, notify }) {
  const fileInputRef = useRef(null);
  const [documents, setDocuments] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [ownerId, setOwnerId] = useState("");
  const [appointmentId, setAppointmentId] = useState("");
  const [category, setCategory] = useState("medical_record");
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const patientOptions = user.role === "doctor"
    ? [...new Map(appointments.map(item => [String(item.patient_id), { id: item.patient_id, name: item.patient_name }])).values()]
    : patients;
  const selectedAppointments = appointments.filter(item => String(item.patient_id) === String(ownerId));

  async function load() {
    setLoading(true);
    try {
      const docsPromise = api("/api/documents");
      const jobs = [docsPromise];
      if (user.role !== "patient") jobs.push(api("/api/appointments"));
      if (user.role === "admin") jobs.push(api("/api/users"));
      const values = await Promise.all(jobs);
      setDocuments(values[0]);
      if (user.role !== "patient") setAppointments(values[1]);
      if (user.role === "admin") setPatients(values[2].filter(item => item.role === "patient" && item.is_active));
      setError("");
    } catch { setError("No se pudieron cargar los documentos. Inténtalo nuevamente."); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function upload(event) {
    event.preventDefault();
    if (!file) return;
    setSaving(true);
    setError("");
    try {
      const request = await api("/api/documents/upload-url", { method: "POST", body: JSON.stringify({ ownerId: ownerId || undefined, appointmentId: appointmentId || undefined, category, fileName: file.name, contentType: file.type || (file.name.toLowerCase().endsWith(".dcm") ? "application/dicom" : ""), sizeBytes: file.size }) });
      const uploadHeaders = { ...request.uploadHeaders };
      if (request.uploadMode === "local") {
        const token = localStorage.getItem("medicare_token");
        if (token) uploadHeaders.Authorization = "Bearer " + token;
      }
      const uploadResponse = await fetch(request.uploadUrl, { method: "PUT", headers: uploadHeaders, body: file });
      if (!uploadResponse.ok) throw new Error("No se pudo guardar el documento. Inténtalo nuevamente.");
      await api(`/api/documents/${request.documentId}/complete`, { method: "POST" });
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      notify("Documento clínico almacenado.");
      await load();
    } catch (e) { const message = friendlyDocumentError(e.message, "No se pudo guardar el documento. Inténtalo nuevamente más tarde."); setError(message); notify(message, "error"); }
    finally { setSaving(false); }
  }

  async function download(document) {
    let objectUrl = "";
    try {
      const token = localStorage.getItem("medicare_token");
      const response = await fetch("/api/documents/" + document.id + "/download", {
        headers: token ? { Authorization: "Bearer " + token } : {}
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.message || "No se pudo descargar el documento.");
      }
      const contentType = response.headers.get("content-type") || "";
      const link = window.document.createElement("a");
      if (contentType.includes("application/json")) {
        const result = await response.json();
        link.href = result.url;
        link.target = "_blank";
        link.rel = "noreferrer";
      } else {
        objectUrl = window.URL.createObjectURL(await response.blob());
        link.href = objectUrl;
        link.download = document.original_name;
      }
      window.document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      notify(friendlyDocumentError(error.message, "No se pudo descargar el documento. Inténtalo nuevamente."), "error");
    } finally {
      if (objectUrl) window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
    }
  }

  return <div className="page-content platform-page">
    <div className="page-title-row"><div><div className="page-kicker">EXPEDIENTE DIGITAL</div><h1>{user.role === "patient" ? "Mis documentos" : "Documentos clínicos"}</h1><p>{user.role === "patient" ? "Consulta los documentos asociados a tu atención." : "Agrega documentos a la historia de un paciente y consulta los que tienes permiso para ver."}</p></div><span className="soft-pill"><LockKeyhole size={14}/> Acceso protegido</span></div>
    {user.role !== "patient" && <form className="panel document-upload-panel" onSubmit={upload}>
      <div className="panel-heading"><div><h2>Agregar documento</h2><p>PDF, JPG y PNG hasta 20 MB; imágenes médicas hasta 100 MB.</p></div><span className="document-upload-badge"><UploadCloud size={18}/></span></div>
      <div className="document-form-grid"><div className="field"><label>Paciente</label><select value={ownerId} onChange={event => { setOwnerId(event.target.value); setAppointmentId(""); }} required><option value="">Seleccionar paciente</option>{patientOptions.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}</select></div><div className="field"><label>Cita asociada (opcional)</label><select value={appointmentId} onChange={event => setAppointmentId(event.target.value)} disabled={!ownerId}><option value="">Sin cita asociada</option>{selectedAppointments.map(item => <option key={item.id} value={item.id}>{formatDate(item.scheduled_at, false)} · {item.reason}</option>)}</select></div><div className="field"><label>Tipo de documento</label><select value={category} onChange={event => setCategory(event.target.value)}>{documentCategories.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></div><div className="field"><label>Archivo</label><input ref={fileInputRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.dcm,.dicom,application/pdf,image/jpeg,image/png,application/dicom" onChange={event => setFile(event.target.files?.[0] || null)} required/></div></div>
      {error && <div className="module-error">{error}</div>}
      <div className="document-upload-actions"><span><ShieldCheck size={15}/> El acceso queda limitado a las personas autorizadas para atender al paciente.</span><button className="primary-button" disabled={saving || !file}><UploadCloud size={16}/>{saving ? "Subiendo…" : "Guardar documento"}</button></div>
    </form>}
    {user.role === "patient" && <div className="platform-note"><LockKeyhole size={17}/><span>Tus documentos de atención aparecerán aquí. El acceso está limitado a las personas autorizadas para atenderte.</span></div>}
    <section className="panel table-panel platform-panel"><div className="panel-heading"><div><h2>Documentos disponibles</h2><p>{documents.length} {documents.length === 1 ? "documento disponible" : "documentos disponibles"}</p></div><button className="text-button" onClick={load}><RefreshCw size={14}/> Actualizar</button></div>
      {loading ? <div className="empty-state">Cargando documentos…</div> : error && !documents.length ? <div className="empty-state"><FileText size={24}/><strong>No se pudieron cargar los documentos</strong><span>{error}</span></div> : documents.length ? <div className="document-list">{documents.map(document => <article className="document-row" key={document.id}><span className="document-file-icon"><FileText size={19}/></span><div className="document-row-copy"><strong>{document.original_name}</strong><small>{user.role !== "patient" ? `${document.owner_name} · ` : ""}{documentCategories.find(([value]) => value === document.category)?.[1] || "Documento"} · {formatBytes(document.size_bytes)} · {formatDate(document.created_at, false)}</small><small>Subido por {document.uploader_name}</small></div><button className="secondary-button" onClick={() => download(document)}><Download size={15}/> Descargar</button></article>)}</div> : <div className="empty-state"><FileText size={24}/><strong>Aún no hay documentos</strong><span>Los documentos de atención aparecerán aquí cuando estén disponibles.</span></div>}
    </section>

  </div>;
}

export function ClinicalRecords({ user, notify }) {
  const isDoctor = user.role === "doctor";
  const [records, setRecords] = useState([]);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({ summary: "", assessment: "", plan: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    try { setRecords(await api("/api/clinical-records")); setError(""); }
    catch (e) { setError(e.message || "No se pudo cargar el historial."); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  function openRecord(record) {
    setSelected(record);
    setForm({ summary: record.summary || "", assessment: record.assessment || "", plan: record.plan || "" });
  }

  async function save(event, publish = false) {
    event?.preventDefault();
    if (!selected || !isDoctor) return;
    setSaving(true);
    setError("");
    try {
      await api("/api/clinical-records", {
        method: "POST",
        body: JSON.stringify({ appointmentId: selected.appointment_id, ...form, publish })
      });
      notify(publish ? "El resumen fue compartido con el paciente." : "El borrador quedó guardado.");
      setSelected(null);
      await load();
    } catch (e) { setError(e.message || "No se pudo guardar el resumen."); }
    finally { setSaving(false); }
  }

  return <div className="page-content platform-page clinical-records-page">
    <div className="page-title-row">
      <div><div className="page-kicker">{isDoctor ? "SEGUIMIENTO DE ATENCIONES" : "TU INFORMACIÓN DE SALUD"}</div><h1>{isDoctor ? "Notas clínicas" : "Mi historial de atención"}</h1><p>{isDoctor ? "Registra el resumen de una atención finalizada y compártelo con el paciente." : "Consulta los resúmenes que tu profesional compartió contigo."}</p></div>
      <button className="secondary-button" onClick={load} disabled={loading}><RefreshCw size={15}/> Actualizar</button>
    </div>

    {error && !selected && <div className="module-error">{error}</div>}
    {!isDoctor ? <section className="clinical-record-list" aria-label="Historial de atención">
      {loading ? <div className="panel empty-state">Cargando historial…</div> : records.length ? records.map(record => <article className="panel clinical-record-card" key={record.id}>
        <div className="clinical-record-card-head"><span className="clinical-record-icon"><FileText size={19}/></span><div><strong>{record.doctor_name}</strong><small>{record.specialty || "Profesional médico"} · {formatDate(record.scheduled_at)}</small></div><span className="clinical-record-shared"><Check size={14}/> Compartido</span></div>
        <div className="clinical-note-section"><h2>Resumen de la atención</h2><p>{record.summary}</p></div>
        {record.assessment && <div className="clinical-note-section"><h3>Evaluación del profesional</h3><p>{record.assessment}</p></div>}
        {record.plan && <div className="clinical-note-section"><h3>Plan de seguimiento</h3><p>{record.plan}</p></div>}
      </article>) : <div className="panel empty-state"><FileText size={25}/><strong>Aún no tienes resúmenes compartidos</strong><span>Cuando el profesional comparta el resumen de una atención, aparecerá aquí.</span></div>}
    </section> : <>
      <section className="panel table-panel platform-panel clinical-record-list">
        <div className="panel-heading"><div><h2>Atenciones finalizadas</h2><p>{records.length} {records.length === 1 ? "atención" : "atenciones"} asignadas a tu agenda</p></div></div>
        {loading ? <div className="empty-state">Cargando atenciones…</div> : records.length ? <div className="clinical-encounter-list">{records.map(record => <article className="clinical-encounter-row" key={record.appointment_id}>
          <span className="clinical-record-icon"><FileText size={18}/></span><div className="clinical-encounter-copy"><strong>{record.patient_name}</strong><span>{formatDate(record.scheduled_at)} · {record.reason}</span></div>
          <span className={`clinical-record-state ${record.record_status === "published" ? "published" : record.record_status === "draft" ? "draft" : "empty"}`}>{record.record_status === "published" ? "Compartido" : record.record_status === "draft" ? "Borrador" : "Sin resumen"}</span>
          <button className="secondary-button" onClick={() => openRecord(record)}>{record.record_status === "published" ? "Ver resumen" : record.record_status === "draft" ? "Continuar" : "Registrar resumen"}</button>
        </article>)}</div> : <div className="empty-state"><FileText size={25}/><strong>No hay atenciones finalizadas</strong><span>Las atenciones completadas aparecerán aquí para que registres su resumen.</span></div>}
      </section>

      {selected && <section className="panel clinical-note-editor">
        <div className="panel-heading"><div><span className="section-eyebrow">{selected.patient_name} · {formatDate(selected.scheduled_at)}</span><h2>{selected.record_status === "published" ? "Resumen compartido" : "Resumen de atención"}</h2><p>{selected.record_status === "published" ? "Este resumen ya fue compartido y está cerrado." : "El resumen se compartirá con el paciente cuando lo publiques."}</p></div><button type="button" className="icon-button" aria-label="Cerrar" onClick={() => { setSelected(null); setError(""); }}><X size={18}/></button></div>
        <form onSubmit={event => save(event, false)}>
          <div className="field"><label htmlFor="clinical-summary">Resumen de la atención</label><textarea id="clinical-summary" rows="4" maxLength={5000} minLength={3} required disabled={selected.record_status === "published"} value={form.summary} onChange={event => setForm(current => ({ ...current, summary: event.target.value }))}/></div>
          <div className="field"><label htmlFor="clinical-assessment">Evaluación del profesional</label><textarea id="clinical-assessment" rows="3" maxLength={5000} disabled={selected.record_status === "published"} value={form.assessment} onChange={event => setForm(current => ({ ...current, assessment: event.target.value }))}/></div>
          <div className="field"><label htmlFor="clinical-plan">Plan de seguimiento</label><textarea id="clinical-plan" rows="3" maxLength={5000} disabled={selected.record_status === "published"} value={form.plan} onChange={event => setForm(current => ({ ...current, plan: event.target.value }))}/></div>
          {error && <div className="module-error">{error}</div>}
          <div className="clinical-note-actions"><button type="button" className="secondary-button" onClick={() => setSelected(null)}>Cerrar</button>{selected.record_status !== "published" && <><button type="submit" className="secondary-button" disabled={saving}>{saving ? "Guardando…" : "Guardar borrador"}</button><button type="button" className="primary-button" disabled={saving || form.summary.trim().length < 3} onClick={event => save(event, true)}>{saving ? "Guardando…" : "Guardar y compartir"}</button></>}</div>
        </form>
      </section>}
    </>}
    <div className="platform-note"><ShieldCheck size={17}/><span>Solo el profesional asignado puede redactar el resumen. El paciente lo verá después de que se comparta.</span></div>
  </div>;
}

export function SecuritySettings({ notify }) {
  const [status, setStatus] = useState(null);
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    try { setStatus(await api("/api/auth/mfa/status")); }
    catch (e) { setError(friendlySecurityError(e.message, "No se pudo actualizar la seguridad. Inténtalo nuevamente.")); }
  }
  useEffect(() => { load(); }, []);

  async function startSetup() {
    setBusy(true); setError("");
    try { setSetup(await api("/api/auth/mfa/setup", { method: "POST", body: JSON.stringify({}) })); }
    catch (e) { setError(friendlySecurityError(e.message, "No se pudo actualizar la seguridad. Inténtalo nuevamente.")); }
    finally { setBusy(false); }
  }
  async function enable(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await api("/api/auth/mfa/enable", { method: "POST", body: JSON.stringify({ code }) });
      setRecoveryCodes(result.recoveryCodes || []); setSetup(null); setCode(""); setStatus({ enabled: true, method: "totp" });
      notify("La verificación adicional está activada para tu cuenta.");
    } catch (e) { setError(friendlySecurityError(e.message, "No se pudo actualizar la seguridad. Inténtalo nuevamente.")); }
    finally { setBusy(false); }
  }
  async function disable(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await api("/api/auth/mfa/disable", { method: "POST", body: JSON.stringify({ password, code }) });
      setStatus({ enabled: false, method: "totp" }); setPassword(""); setCode(""); setRecoveryCodes([]);
      notify("La verificación adicional se desactivó para tu cuenta.");
    } catch (e) { setError(friendlySecurityError(e.message, "No se pudo actualizar la seguridad. Inténtalo nuevamente.")); }
    finally { setBusy(false); }
  }

  return <div className="page-content platform-page">
    <div className="page-title-row"><div><div className="page-kicker">PROTECCIÓN DE CUENTA</div><h1>Seguridad</h1><p>Configura una verificación adicional para iniciar sesión.</p></div><span className={`soft-pill ${status?.enabled ? "security-enabled" : ""}`}><ShieldCheck size={14}/>{status?.enabled ? "Verificación activada" : "Verificación desactivada"}</span></div>
    <section className="panel security-panel"><div className="security-panel-icon"><LockKeyhole size={23}/></div><div className="security-panel-copy"><span className="section-eyebrow">SEGURIDAD DE TU CUENTA</span><h2>App de códigos de seguridad</h2><p>Usa una app de seguridad para generar un código de seis dígitos. Tu clave se guarda protegida.</p></div>
      {error && <div className="module-error">{error}</div>}
      {recoveryCodes.length > 0 && <div className="recovery-codes"><strong>Guarda tus códigos de recuperación ahora</strong><p>Solo se muestran una vez. Cada código sirve para un único acceso.</p><div>{recoveryCodes.map(value => <code key={value}>{value}</code>)}</div><button className="secondary-button" onClick={() => navigator.clipboard?.writeText(recoveryCodes.join("\n"))}>Copiar códigos</button></div>}
      {status?.enabled ? <form className="security-disable-form" onSubmit={disable}><div className="security-active-note"><Check size={17}/><span>La verificación adicional está activada. Necesitarás un código de tu app al iniciar sesión.</span></div><div className="security-form-fields"><div className="field"><label>Contraseña actual</label><input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required/></div><div className="field"><label>Código de seguridad</label><input value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" pattern="[0-9]{6}" placeholder="000000" required/></div></div><button className="danger-button security-disable-button" disabled={busy}>{busy ? "Verificando…" : "Desactivar verificación"}</button></form>
        : setup ? <form className="mfa-setup-form" onSubmit={enable}><div className="mfa-setup-content"><img src={setup.qrCodeDataUrl} alt="Código QR para configurar la verificación"/><div><strong>1. Escanea el código</strong><p>Abre la app de códigos de seguridad y escanea este código QR.</p><strong>2. Verifica la configuración</strong><p>Ingresa el código que aparece en la app para confirmar la configuración.</p><code className="mfa-secret">{setup.secret}</code><small>Si no puedes escanearlo, ingresa esta clave en la app.</small></div></div><div className="security-form-fields"><div className="field"><label>Código de seis dígitos</label><input value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" pattern="[0-9]{6}" placeholder="000000" required/></div><button className="primary-button" disabled={busy}>{busy ? "Verificando…" : "Activar verificación"}</button></div></form>
        : <div className="security-start"><div className="security-pending-note"><ShieldCheck size={17}/><span>La verificación adicional aún no está activada. Puedes configurarla ahora.</span></div><button className="primary-button" onClick={startSetup} disabled={busy}>{busy ? "Preparando…" : "Configurar verificación"}</button></div>}
    </section>
    
  </div>;
}

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
