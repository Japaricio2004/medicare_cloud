import { useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, CalendarDays, Check,
  CircleHelp, ClipboardList, Clock3, HeartPulse, LayoutDashboard, LogOut,
  Menu, MessageSquare, Plus, Search, ShieldCheck, Stethoscope, UserRound,
  Users, Video, X, AlertTriangle, Play, PhoneOff, FileText, CalendarCheck,
  MoreHorizontal, Sparkles, LockKeyhole, Mail, Eye, EyeOff, Activity as ActivityIcon
} from "lucide-react";
import { api, formatDate, roleLabel } from "./lib/api.js";
import VideoCall from "./VideoCall.jsx";
import { NotificationCenter, AuditTrail, OperationsDashboard, MedicalDocuments, SecuritySettings, ClinicalRecords } from "./PlatformModules.jsx";

const navigationByRole = {
  patient: [
    { id: "dashboard", label: "Mi espacio", icon: LayoutDashboard },
    { id: "appointments", label: "Mis citas", icon: CalendarDays },
    { id: "triage", label: "Mi orientación", icon: ClipboardList },
    { id: "consultations", label: "Mis videoconsultas", icon: Video },
    { id: "clinical-records", label: "Mi historial", icon: FileText },
    { id: "documents", label: "Mis documentos", icon: FileText },
    { id: "security", label: "Seguridad", icon: ShieldCheck }
  ],
  doctor: [
    { id: "dashboard", label: "Panel médico", icon: LayoutDashboard },
    { id: "appointments", label: "Mi agenda", icon: CalendarDays },
    { id: "triage", label: "Revisión de triajes", icon: ClipboardList },
    { id: "consultations", label: "Atención virtual", icon: Video },
    { id: "clinical-records", label: "Notas clínicas", icon: FileText },
    { id: "documents", label: "Documentos clínicos", icon: FileText },
    { id: "security", label: "Seguridad", icon: ShieldCheck }
  ],
  admin: [
    { id: "dashboard", label: "Panel general", icon: LayoutDashboard },
    { id: "appointments", label: "Citas de la clínica", icon: CalendarDays },
    { id: "triage", label: "Triajes", icon: ClipboardList },
    { id: "consultations", label: "Videoconsultas", icon: Video },
    { id: "users", label: "Usuarios", icon: Users },
    { id: "documents", label: "Documentos clínicos", icon: FileText },
    { id: "operations", label: "Operaciones", icon: ActivityIcon },
    { id: "audit", label: "Actividad", icon: ClipboardList },
    { id: "security", label: "Seguridad", icon: ShieldCheck }
  ]
};

function getNavItems(role) {
  return navigationByRole[role] || navigationByRole.patient;
}
const statusLabels = {
  scheduled: "Programada",
  confirmed: "Confirmada",
  in_progress: "En consulta",
  completed: "Completada",
  cancelled: "Cancelada"
};

const priorityLabels = {
  routine: "Regular",
  priority: "Prioritaria",
  urgent: "Señales de alarma"
};

function App() {
  const [user, setUser] = useState(null);
  const [view, setView] = useState("dashboard");
  const [booting, setBooting] = useState(true);
  const [toast, setToast] = useState(null);
  const [mobileNav, setMobileNav] = useState(false);
  const [bookingRequested, setBookingRequested] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("medicare_token");
    if (!token) {
      setBooting(false);
      return;
    }
    api("/api/auth/me")
      .then((data) => setUser(data.user))
      .catch(() => localStorage.removeItem("medicare_token"))
      .finally(() => setBooting(false));
  }, []);

  const notify = (message, type = "success") => {
    setToast({ message, type });
    window.setTimeout(() => setToast(null), 3600);
  };

  const login = (data) => {
    localStorage.setItem("medicare_token", data.token);
    setUser(data.user);
    setView("dashboard");
  };

  const logout = () => {
    localStorage.removeItem("medicare_token");
    setUser(null);
    setView("dashboard");
  };

  const requestBooking = () => {
    setBookingRequested(true);
    navigateTo("appointments");
  };

  const navigateTo = (nextView) => {
    if (["users", "operations", "audit"].includes(nextView) && user?.role !== "admin") return;
    setView(nextView);
    setMobileNav(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  if (booting) {
    return <div className="loading-screen"><div className="brand-mark"><HeartPulse size={25}/></div><span>Cargando MediCare Cloud...</span></div>;
  }

  if (!user) return <Login onLogin={login} notify={notify} />;

  const roleNavItems = getNavItems(user.role);

  return (
    <div className="app-shell">
      <Sidebar user={user} navItems={roleNavItems} view={view} setView={navigateTo} mobileNav={mobileNav} />
      {mobileNav && <div className="mobile-scrim" onClick={() => setMobileNav(false)} />}
      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileNav(!mobileNav)} aria-label="Abrir menú"><Menu size={20}/></button>
          <div className="breadcrumbs"><span>Plataforma</span><span className="crumb-slash">/</span><strong>{roleNavItems.find(n => n.id === view)?.label || "Resumen"}</strong></div>
          <div className="topbar-actions">
            <div className="secure-label"><ShieldCheck size={15}/> Portal de atención</div>
            <NotificationCenter onNavigate={navigateTo}/>
            <div className="top-user">
              <div className="avatar avatar-small">{initials(user.name)}</div>
              <div className="top-user-copy"><strong>{user.name}</strong><span>{user.role === "patient" ? "DNI: " + (user.documentNumber || "No registrado") : roleLabel(user.role) + " · " + (user.username || user.email?.split("@")[0] || "")}</span></div>
            </div>
            <button type="button" className="topbar-logout" onClick={logout}><LogOut size={16}/><span>Cerrar sesión</span></button>
          </div>
        </header>

        <div className="page-wrap">
          {view === "dashboard" && <Dashboard user={user} setView={navigateTo} notify={notify} onBook={requestBooking}/>}
          {view === "appointments" && <Appointments user={user} notify={notify} openBookingOnLoad={bookingRequested} onBookingHandled={() => setBookingRequested(false)}/>}
          {view === "triage" && <Triage user={user} notify={notify}/>}
          {view === "consultations" && <Consultations user={user} notify={notify}/>}
          {view === "clinical-records" && user.role !== "admin" && <ClinicalRecords user={user} notify={notify}/>}
          {view === "users" && user.role === "admin" && <UserManagement notify={notify} currentUser={user}/>}
          {view === "documents" && <MedicalDocuments user={user} notify={notify}/>}
          {view === "operations" && user.role === "admin" && <OperationsDashboard notify={notify}/>}
          {view === "audit" && user.role === "admin" && <AuditTrail notify={notify}/>}
          {view === "security" && <SecuritySettings notify={notify}/>}
        </div>
      </main>
      {toast && <div className={`toast ${toast.type}`}><span className="toast-icon">{toast.type === "error" ? <AlertTriangle size={17}/> : <Check size={17}/>}</span>{toast.message}</div>}
    </div>
  );
}

function Sidebar({ user, navItems, view, setView, mobileNav }) {
  return (
    <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
      <div className="brand">
        <div className="brand-mark"><HeartPulse size={23}/></div>
        <div><strong>MediCare<span>Cloud</span></strong><small>PLATAFORMA DE SALUD</small></div>
      </div>
      <div className="workspace-label">MENÚ PRINCIPAL</div>
      <nav className="side-nav" aria-label="Navegación principal">
        {navItems.map((item) => {
          const Icon = item.icon;
          return <button key={item.id} aria-current={view === item.id ? "page" : undefined} className={`nav-link ${view === item.id ? "active" : ""}`} onClick={() => setView(item.id)}>
            <span className="nav-icon"><Icon size={19} strokeWidth={1.9}/></span><span className="nav-label">{item.label}</span><span className="nav-active-mark"/>
          </button>;
        })}
      </nav>
      <div className="sidebar-bottom">
        <div className="support-card">
          <div className="support-card-art"><div className="support-heart"><HeartPulse size={22}/></div><span className="support-sparkle">✦</span></div>
          <span className="support-kicker">MEDICARE CARE</span>
          <strong>Tu salud, más cerca.</strong>
          <p>Accede a tus herramientas de atención en un solo espacio.</p>
          <button type="button" className="support-action" aria-label={user.role === "admin" ? "Abrir directorio de usuarios" : "Abrir orientación"} onClick={() => setView(user.role === "admin" ? "users" : "triage")}>{user.role === "admin" ? "Ver directorio" : "Abrir orientación"}<ArrowUpRight size={15}/></button>
        </div>
        <div className="sidebar-foot"><span>MediCare Cloud</span><span>v1.0</span></div>
      </div>
    </aside>
  );
}

function PageHero({ eyebrow, title, description, Icon = HeartPulse, tag = "Atención conectada", tone = "teal", action }) {
  return (
    <section className={`page-hero page-hero-${tone}`}>
      <div className="page-hero-copy">
        <div className="page-kicker">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="page-hero-art" aria-hidden="true">
        <div className="page-hero-orbit orbit-one"/><div className="page-hero-orbit orbit-two"/>
        <div className="page-hero-icon"><Icon size={35} strokeWidth={1.8}/></div>
        <div className="page-hero-art-tag"><span className="hero-tag-dot"/>{tag}</div>
        <div className="page-hero-art-check"><ShieldCheck size={18}/></div>
      </div>
      {action && <div className="page-hero-action">{action}</div>}
    </section>
  );
}

function CareArtwork() {
  return (
    <svg className="care-artwork" viewBox="0 0 540 390" role="img" aria-label="Ilustración de atención médica conectada">
      <defs>
        <linearGradient id="coat" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#dceff1"/></linearGradient>
        <linearGradient id="scrub" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#31b1aa"/><stop offset="1" stopColor="#147c88"/></linearGradient>
        <linearGradient id="screen" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#e6f8f5"/><stop offset="1" stopColor="#c7eeea"/></linearGradient>
        <filter id="softShadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="15" stdDeviation="13" floodColor="#153d50" floodOpacity=".13"/></filter>
      </defs>
      <ellipse cx="291" cy="345" rx="193" ry="24" fill="#144354" opacity=".09"/>
      <circle cx="304" cy="184" r="156" fill="#bce8e1" opacity=".48"/>
      <circle cx="304" cy="184" r="122" fill="#e0f4ef"/>
      <path d="M117 281c20-28 42-38 65-29 18 7 23 28 35 36 12 9 30 5 45 7v32H92c3-17 11-33 25-46Z" fill="#8bd0c4" opacity=".55"/>
      <g filter="url(#softShadow)">
        <rect x="365" y="51" width="130" height="88" rx="18" fill="#fff"/>
        <rect x="382" y="68" width="32" height="32" rx="10" fill="#e3f5f1"/>
        <path d="M397 74v20m-10-10h20" stroke="#198d8a" strokeWidth="3.2" strokeLinecap="round"/>
        <path d="M424 75h50M424 87h38M382 112h86" stroke="#b4cbd0" strokeWidth="5" strokeLinecap="round"/>
      </g>
      <g>
        <path d="M226 286c2-52 16-90 48-108h58c28 17 43 55 47 108l-12 29H239l-13-29Z" fill="url(#coat)"/>
        <path d="M261 185c-5 27 2 46 17 59l22 17 21-17c17-15 23-34 17-59l-24-10-53 10Z" fill="url(#scrub)"/>
        <path d="m261 186 17 14-11 28-21-31 15-11Zm78 0-17 14 11 28 21-31-15-11Z" fill="#fff"/>
        <path d="M285 239c2 20 5 37 16 37s14-17 16-37" fill="none" stroke="#177c87" strokeWidth="5" strokeLinecap="round"/>
        <circle cx="317" cy="276" r="6" fill="#e6a96f"/>
        <path d="M298 182h22v21l-11 9-11-9v-21Z" fill="#f1bd93"/>
        <ellipse cx="309" cy="139" rx="44" ry="50" fill="#f3c9a7"/>
        <path d="M266 142c-8-35 5-63 38-67 32-4 51 17 49 48-9-5-15-16-19-26-14 15-34 22-65 20l-3 25Z" fill="#293c4c"/>
        <path d="M287 150h2m38 0h2" stroke="#314859" strokeWidth="4" strokeLinecap="round"/>
        <path d="M300 168c5 4 13 4 18 0" fill="none" stroke="#bf786c" strokeWidth="3" strokeLinecap="round"/>
        <path d="M296 233v64m27-64v64" stroke="#d2e5e6" strokeWidth="3"/>
        <rect x="326" y="224" width="22" height="28" rx="4" fill="#d7f0ed"/>
        <path d="M331 232h12m-12 6h9" stroke="#3b9996" strokeWidth="2" strokeLinecap="round"/>
      </g>
      <g filter="url(#softShadow)">
        <rect x="63" y="94" width="131" height="150" rx="19" fill="#fff"/>
        <rect x="79" y="111" width="40" height="40" rx="13" fill="url(#screen)"/>
        <circle cx="99" cy="124" r="8" fill="#6ebbb1"/><path d="M85 145c2-9 7-13 14-13s12 4 14 13" fill="#6ebbb1"/>
        <path d="M130 119h45M130 132h34" stroke="#b6c9ce" strokeWidth="5" strokeLinecap="round"/>
        <path d="M80 172h96" stroke="#e6eef0" strokeWidth="2"/>
        <rect x="80" y="185" width="19" height="19" rx="6" fill="#e7f5f0"/><path d="m85 194 4 4 7-9" fill="none" stroke="#328e79" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M108 193h66" stroke="#c5d4d8" strokeWidth="4" strokeLinecap="round"/>
        <rect x="80" y="214" width="19" height="19" rx="6" fill="#edf2fb"/><path d="M108 222h49" stroke="#c5d4d8" strokeWidth="4" strokeLinecap="round"/>
      </g>
      <g filter="url(#softShadow)">
        <rect x="356" y="253" width="128" height="62" rx="17" fill="#fff"/>
        <circle cx="378" cy="284" r="12" fill="#e7f5ee"/>
        <path d="m373 284 4 4 7-8" fill="none" stroke="#268b73" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M401 278h65M401 291h43" stroke="#bdd0d4" strokeWidth="5" strokeLinecap="round"/>
      </g>
      <path d="M427 198v-13m-6 7h13" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".9"/>
      <circle cx="435" cy="192" r="19" fill="#51aaa0" opacity=".22"/>
      <path d="M169 74c5-12 14-17 25-15" fill="none" stroke="#49aca2" strokeWidth="3" strokeLinecap="round" opacity=".65"/>
      <circle cx="186" cy="53" r="4" fill="#e9b27d"/><circle cx="225" cy="97" r="5" fill="#e9b27d" opacity=".8"/>
    </svg>
  );
}

function Login({ onLogin, notify }) {
  const [mode, setMode] = useState("login");
  const [accountType, setAccountType] = useState("patient");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [documentNumber, setDocumentNumber] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loginError, setLoginError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const data = mode === "mfa"
        ? await api("/api/auth/mfa/verify", { method: "POST", body: JSON.stringify({ challengeToken, code: mfaCode }) })
        : mode === "login"
          ? await api("/api/auth/login", { method: "POST", body: JSON.stringify({ identifier, accountType, password }) })
          : await api("/api/auth/register", { method: "POST", body: JSON.stringify({ name, email, password, documentNumber }) });
      setLoginError("");
      if (data.mfaRequired) {
        setChallengeToken(data.challengeToken);
        setMode("mfa");
        setPassword("");
        return;
      }
      onLogin(data);
    } catch (error) {
      setLoginError(error.message);
      notify(error.message, "error");
    } finally {
      setBusy(false);
    }
  }

  function chooseAccountType(type) {
    setAccountType(type);
    setIdentifier("");
    setLoginError("");
  }

  return (
    <div className="login-shell">
      <section className="login-visual">
        <div className="login-visual-top">
          <div className="brand brand-light"><div className="brand-mark"><HeartPulse size={23}/></div><div><strong>MediCare<span>Cloud</span></strong><small>PLATAFORMA DE SALUD</small></div></div>
          <span className="demo-pill"><span/> SALUD CONECTADA</span>
        </div>
        <div className="login-hero">
          <div className="eyebrow"><span/> TU ESPACIO DE SALUD</div>
          <h1>Atención médica<br/><em>más cerca de ti.</em></h1>
          <p>Organiza tus citas y mantente conectado con tu equipo de atención, estés donde estés.</p>
          <div className="login-feature-list">
            <span><CalendarCheck size={15}/> Citas</span>
            <span><ClipboardList size={15}/> Orientación</span>
            <span><Video size={15}/> Atención virtual</span>
          </div>
        </div>
        <div className="login-artwork"><CareArtwork/></div>
        <div className="login-visual-footer"><span>© 2026 MediCare Cloud</span><span><ShieldCheck size={14}/> Acceso protegido a tu información</span></div>
      </section>
      <section className="login-form-side">
        <div className="login-form-wrap">
          <div className="mobile-brand brand"><div className="brand-mark"><HeartPulse size={23}/></div><div><strong>MediCare<span>Cloud</span></strong><small>PLATAFORMA DE SALUD</small></div></div>
          <div className="form-heading">
            <span className="form-overline">{mode === "login" ? "BIENVENIDO" : mode === "mfa" ? "VERIFICACIÓN DE SEGURIDAD" : "REGISTRO DE PACIENTE"}</span>
            <h2>{mode === "login" ? "Inicia sesión" : mode === "mfa" ? "Verifica tu identidad" : "Crea tu cuenta"}</h2>
            <p>{mode === "login" ? accountType === "patient" ? "Ingresa con tu DNI y contraseña." : "Ingresa con el usuario y contraseña asignados por la clínica." : mode === "mfa" ? "Ingresa el código de seguridad de tu aplicación o uno de recuperación." : "Regístrate para solicitar y revisar tus citas."}</p>
          </div>
          {loginError && <div className="login-error"><AlertTriangle size={15}/>{loginError}</div>}
          {mode === "login" && <div className="login-audience-switch" role="group" aria-label="Tipo de cuenta">
            <button type="button" className={accountType === "patient" ? "login-audience-tab active" : "login-audience-tab"} onClick={() => chooseAccountType("patient")}><UserRound size={16}/> Paciente</button>
            <button type="button" className={accountType === "staff" ? "login-audience-tab active" : "login-audience-tab"} onClick={() => chooseAccountType("staff")}><Stethoscope size={16}/> Médico / administrador</button>
          </div>}
          <form onSubmit={submit} className="auth-form">
            {mode === "mfa" ? <>
              <label>Código de seguridad</label>
              <div className="input-wrap"><LockKeyhole size={17}/><input value={mfaCode} onChange={e => setMfaCode(e.target.value.replace(/[^a-fA-F0-9]/g, "").slice(0, 10))} placeholder="000000" autoComplete="one-time-code" required autoFocus/></div>
            </> : <>
            {mode === "register" ? <>
              <label>Nombre completo</label>
              <div className="input-wrap"><UserRound size={17}/><input value={name} onChange={e => setName(e.target.value)} placeholder="Ej. Andrea Torres" required minLength={3}/></div>
              <label>DNI</label>
              <div className="input-wrap"><FileText size={17}/><input value={documentNumber} onChange={e => setDocumentNumber(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="8 dígitos" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} required autoComplete="off"/></div>
              <label>Correo electrónico</label>
              <div className="input-wrap"><Mail size={17}/><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="nombre@correo.com" required autoComplete="email"/></div>
            </> : <>
              <label>{accountType === "patient" ? "DNI o correo electrónico" : "Nombre de usuario"}</label>
              <div className="input-wrap">{accountType === "patient" ? <FileText size={17}/> : <UserRound size={17}/>}<input type="text" value={identifier} onChange={e => { const value = e.target.value; setIdentifier(accountType === "patient" ? /^\d*$/.test(value) ? value.slice(0, 8) : value.trim().slice(0, 180) : value.trim().slice(0, 64)); }} placeholder={accountType === "patient" ? "Ingresa tus 8 dígitos" : "Ej. doctora"} inputMode={accountType === "patient" && /^\d*$/.test(identifier) ? "numeric" : "text"} pattern={accountType === "patient" && /^\d*$/.test(identifier) ? "[0-9]{8}" : undefined} maxLength={accountType === "patient" ? 180 : 64} required autoComplete="username"/></div>
              <small className="login-field-hint">{accountType === "patient" ? "Usa tu DNI de 8 dígitos. Si tu cuenta todavía no tiene DNI, ingresa el correo registrado." : "Usa el usuario que te asignó la clínica (por ejemplo, doctora)."}</small>
            </>}
            <label>Contraseña</label>
            <div className="input-wrap"><LockKeyhole size={17}/><input type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="Ingresa tu contraseña" required minLength={mode === "register" ? 8 : 6} autoComplete={mode === "register" ? "new-password" : "current-password"}/><button type="button" className="password-toggle" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={16}/> : <Eye size={16}/>}</button></div>
            </>}
            {mode === "login" && <div className="form-row"><label className="remember-check"><input type="checkbox" defaultChecked/> Mantener sesión</label></div>}
            <button className="primary-button auth-submit" disabled={busy}>{busy ? "Verificando…" : mode === "login" ? "Ingresar a MediCare" : mode === "mfa" ? "Verificar código" : "Crear cuenta"} <ArrowUpRight size={17}/></button>
          </form>
          <div className="auth-switch">{mode === "mfa" ? <button type="button" onClick={() => { setMode("login"); setChallengeToken(""); setMfaCode(""); }}>Volver al inicio de sesión</button> : mode === "login" ? <>¿Eres paciente nuevo? <button type="button" onClick={() => { chooseAccountType("patient"); setMode("register"); }}>Crear una cuenta</button></> : <>¿Ya tienes una cuenta? <button type="button" onClick={() => setMode("login")}>Iniciar sesión</button></>}</div>
          <div className="login-legal"><ShieldCheck size={14}/> Tus datos se usan para gestionar tu atención.</div>
        </div>
      </section>
    </div>
  );
}

function UserManagement({ notify, currentUser }) {
  const emptyForm = { name: "", email: "", phone: "", documentNumber: "", birthDate: "", role: "doctor", specialty: "Medicina general", licenseNumber: "", password: "" };
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    api("/api/users")
      .then(setUsers)
      .catch((error) => notify(error.message, "error"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!showCreate) return;
    const closeOnEscape = (event) => { if (event.key === "Escape") setShowCreate(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [showCreate]);

  const filtered = users.filter((person) =>
    (roleFilter === "all" || person.role === roleFilter) &&
    [person.name, person.username || "", person.email, person.specialty || ""].join(" ").toLowerCase().includes(search.toLowerCase())
  );
  const patients = users.filter((person) => person.role === "patient").length;
  const doctors = users.filter((person) => person.role === "doctor").length;
  const updateField = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  async function createUser(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const created = await api("/api/users", {
        method: "POST",
        body: JSON.stringify({ ...form, phone: form.phone || undefined, documentNumber: form.role === "patient" ? form.documentNumber : undefined, birthDate: form.role === "patient" && form.birthDate ? form.birthDate : undefined, specialty: form.role === "doctor" ? form.specialty : undefined, licenseNumber: form.role === "doctor" ? form.licenseNumber || undefined : undefined })
      });
      setUsers((current) => [created, ...current]);
      setRoleFilter("all");
      setSearch("");
      setShowCreate(false);
      setForm(emptyForm);
      notify(created.username ? "Cuenta creada. Usuario para ingresar: " + created.username : "Usuario creado correctamente.");
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function toggleUserStatus(person) {
    const action = person.is_active ? "suspender" : "habilitar";
    if (!window.confirm(`¿Confirmas ${action} la cuenta de ${person.name}?`)) return;
    try {
      const result = await api(`/api/users/${person.id}/status`, { method: "PATCH", body: JSON.stringify({ isActive: !person.is_active }) });
      setUsers(current => current.map(user => user.id === person.id ? { ...user, is_active: result.is_active } : user));
      notify(`Cuenta ${result.is_active ? "habilitada" : "suspendida"}.`);
    } catch (error) { notify(error.message, "error"); }
  }

  function startEditing(person) {
    setEditingUser(person);
    setEditForm({ role: person.role, name: person.name || "", email: person.email || "", phone: person.phone || "", documentNumber: person.patient_document_number || "", birthDate: person.birth_date ? String(person.birth_date).slice(0, 10) : "", specialty: person.specialty || "Medicina general", licenseNumber: person.license_number || "" });
  }

  async function saveUserEdit(event) {
    event.preventDefault();
    setSavingEdit(true);
    try {
      await api(`/api/users/${editingUser.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...editForm, role: editingUser.role === "admin" ? "admin" : editForm.role, phone: editForm.phone || null, documentNumber: editForm.role === "patient" ? editForm.documentNumber : undefined, birthDate: editForm.role === "patient" ? editForm.birthDate || null : undefined, specialty: editForm.role === "doctor" ? editForm.specialty : undefined, licenseNumber: editForm.role === "doctor" ? editForm.licenseNumber || null : undefined })
      });
      setUsers(await api("/api/users"));
      setEditingUser(null);
      notify("Datos de la cuenta actualizados.");
    } catch (error) { notify(error.message, "error"); }
    finally { setSavingEdit(false); }
  }

  return <div className="page-content">
    <div className="page-title-row"><div><div className="page-kicker">ADMINISTRACIÓN</div><h1>Usuarios</h1><p>Directorio general de pacientes y profesionales registrados.</p></div><button type="button" className="primary-button" onClick={() => setShowCreate(true)}><Plus size={16}/> Crear usuario</button></div>
    <div className="stats-grid users-summary-grid"><div className="stat-card"><div className="stat-top"><span>Usuarios totales</span><div className="stat-icon blue"><Users size={19}/></div></div><div className="stat-value">{loading ? "…" : users.length}</div><div className="stat-note">Cuentas registradas</div></div><div className="stat-card"><div className="stat-top"><span>Pacientes</span><div className="stat-icon purple"><UserRound size={19}/></div></div><div className="stat-value">{loading ? "…" : patients}</div><div className="stat-note">Cuentas de pacientes</div></div><div className="stat-card"><div className="stat-top"><span>Profesionales</span><div className="stat-icon green"><Stethoscope size={19}/></div></div><div className="stat-value">{loading ? "…" : doctors}</div><div className="stat-note">Cuentas m&#233;dicas</div></div></div>
    <section className="panel table-panel">
      <div className="panel-heading table-heading"><div><h2>Directorio de la cl&#237;nica</h2><p>{filtered.length} usuarios encontrados</p></div><div className="table-tools"><div className="search-box"><Search size={15}/><input placeholder="Buscar por nombre, correo o especialidad" value={search} onChange={(event) => setSearch(event.target.value)}/></div><select className="filter-select" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="all">Todos los roles</option><option value="patient">Pacientes</option><option value="doctor">Profesionales</option><option value="admin">Administradores</option></select></div></div>
      {loading ? <div className="empty-state">Cargando usuarios...</div> : filtered.length ? <div className="table-scroll mobile-card-list"><table className="responsive-table"><thead><tr><th>PERSONA</th><th>ROL</th><th>USUARIO / CORREO</th><th>ESPECIALIDAD / CONTACTO</th><th>ESTADO</th><th>ACCIONES</th></tr></thead><tbody>{filtered.map((person) => <tr key={person.id}><td data-label="Persona"><strong>{person.name}</strong><small>{person.role === "patient" ? `DNI: ${person.patient_document_number || "No registrado"}` : person.role === "doctor" ? `Colegiatura: ${person.license_number || "No registrada"}` : `ID ${person.id}`}</small></td><td data-label="Rol"><span className={`role-chip role-${person.role}`}>{roleLabel(person.role)}</span></td><td data-label="Usuario / correo">{person.username ? <><strong>{person.username}</strong><small>{person.email}</small></> : person.email}</td><td data-label="Especialidad / contacto">{person.specialty || person.phone || "—"}</td><td data-label="Estado"><span className={`account-status ${person.is_active ? "account-active" : "account-disabled"}`}>{person.is_active ? "Activa" : "Suspendida"}</span></td><td data-label="Acciones"><div className="user-actions"><button type="button" className="account-action" onClick={() => startEditing(person)}>Editar</button><button type="button" className={`account-action ${person.is_active ? "" : "account-enable"}`} disabled={person.id === Number(currentUser.id)} onClick={() => toggleUserStatus(person)}>{person.is_active ? "Suspender" : "Habilitar"}</button></div></td></tr>)}</tbody></table></div> : <div className="empty-state"><Users size={25}/><strong>No hay usuarios para mostrar</strong><span>Cambia el filtro o la b&#250;squeda.</span></div>}
    </section>
    {showCreate && <div className="user-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setShowCreate(false); }}>
      <section className="user-modal" role="dialog" aria-modal="true" aria-labelledby="create-user-title">
        <div className="user-modal-heading"><div><span className="page-kicker">NUEVA CUENTA</span><h2 id="create-user-title">Crear usuario</h2><p>Registra un paciente o un profesional de la cl&#237;nica.</p></div><button type="button" className="icon-button" onClick={() => setShowCreate(false)} disabled={saving} aria-label="Cerrar formulario"><X size={19}/></button></div>
        <form className="user-create-form" onSubmit={createUser}>
          <div className="field"><label htmlFor="new-user-name">Nombre completo</label><input id="new-user-name" name="name" value={form.name} onChange={updateField} placeholder="Ej. Valeria Rojas" minLength={3} maxLength={120} autoComplete="name" required/></div>
          <div className="user-form-grid"><div className="field"><label htmlFor="new-user-email">Correo electr&#243;nico</label><input id="new-user-email" name="email" type="email" value={form.email} onChange={updateField} placeholder="nombre@clinica.pe" maxLength={180} autoComplete="email" required/>{form.role === "doctor" && <small>El usuario para ingresar ser&#225; la parte anterior a @. Ejemplo: doctora.</small>}</div><div className="field"><label htmlFor="new-user-phone">Tel&#233;fono (opcional)</label><input id="new-user-phone" name="phone" type="tel" value={form.phone} onChange={updateField} placeholder="999 000 000" maxLength={30} autoComplete="tel"/></div></div>
          <div className="user-form-grid"><div className="field"><label htmlFor="new-user-role">Tipo de cuenta</label><select id="new-user-role" name="role" value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))}><option value="doctor">Profesional m&#233;dico</option><option value="patient">Paciente</option></select></div>{form.role === "doctor" && <div className="field"><label htmlFor="new-user-specialty">Especialidad</label><input id="new-user-specialty" name="specialty" value={form.specialty} onChange={updateField} placeholder="Medicina general" maxLength={120} required/></div>}</div>
          {form.role === "doctor" && <div className="field"><label htmlFor="new-user-license">N.º de colegiatura (opcional)</label><input id="new-user-license" name="licenseNumber" value={form.licenseNumber} onChange={updateField} maxLength={60} placeholder="CMP"/></div>}
          {form.role === "patient" && <div className="user-form-grid"><div className="field"><label htmlFor="new-user-dni">DNI del paciente</label><input id="new-user-dni" name="documentNumber" value={form.documentNumber} onChange={updateField} inputMode="numeric" pattern="[0-9]{8}" maxLength={8} placeholder="8 dígitos" required/></div><div className="field"><label htmlFor="new-user-birth">Fecha de nacimiento (opcional)</label><input id="new-user-birth" name="birthDate" value={form.birthDate} onChange={updateField} type="date"/></div></div>}
          <div className="field"><label htmlFor="new-user-password">Contrase&#241;a inicial</label><input id="new-user-password" name="password" type="password" value={form.password} onChange={updateField} placeholder="M&#237;nimo 8 caracteres" minLength={8} maxLength={72} autoComplete="new-password" required/><small>Comparte esta contrase&#241;a inicial directamente con la persona.</small></div>
          <div className="user-modal-actions"><button type="button" className="secondary-button" onClick={() => setShowCreate(false)} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}><Plus size={16}/>{saving ? "Creando…" : "Crear cuenta"}</button></div>
        </form>
      </section>
    </div>}
    {editingUser && <div className="user-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !savingEdit) setEditingUser(null); }}>
      <section className="user-modal" role="dialog" aria-modal="true" aria-labelledby="edit-user-title">
        <div className="user-modal-heading"><div><span className="page-kicker">PERFIL DE {roleLabel(editForm.role || editingUser.role).toUpperCase()}</span><h2 id="edit-user-title">Editar cuenta</h2><p>Actualiza los datos del directorio y la información profesional.</p></div><button type="button" className="icon-button" onClick={() => setEditingUser(null)} aria-label="Cerrar"><X size={19}/></button></div>
        <form className="user-create-form" onSubmit={saveUserEdit}>
          {editingUser.role !== "admin" && <div className="field"><label>Rol de la cuenta</label><select value={editForm.role} onChange={event => setEditForm(current => ({ ...current, role: event.target.value, specialty: current.specialty || "Medicina general" }))}><option value="patient">Paciente</option><option value="doctor">Profesional médico</option></select><small>El tipo de cuenta determina qué funciones estarán disponibles. Los cambios quedan registrados.</small></div>}
          <div className="field"><label>Nombre completo</label><input value={editForm.name} onChange={event => setEditForm({ ...editForm, name: event.target.value })} minLength={3} maxLength={120} required/></div>
          <div className="user-form-grid"><div className="field"><label>Correo electrónico</label><input type="email" value={editForm.email} onChange={event => setEditForm({ ...editForm, email: event.target.value })} required/></div><div className="field"><label>Teléfono</label><input value={editForm.phone} onChange={event => setEditForm({ ...editForm, phone: event.target.value })} maxLength={30}/></div></div>
          {editForm.role === "patient" && <div className="user-form-grid"><div className="field"><label>DNI</label><input value={editForm.documentNumber} onChange={event => setEditForm({ ...editForm, documentNumber: event.target.value.replace(/\D/g, "").slice(0, 8) })} inputMode="numeric" pattern="[0-9]{8}" required/></div><div className="field"><label>Fecha de nacimiento</label><input type="date" value={editForm.birthDate} onChange={event => setEditForm({ ...editForm, birthDate: event.target.value })}/></div></div>}
          {editForm.role === "doctor" && <div className="user-form-grid"><div className="field"><label>Especialidad</label><input value={editForm.specialty} onChange={event => setEditForm({ ...editForm, specialty: event.target.value })} maxLength={120} required/></div><div className="field"><label>N.º colegiatura</label><input value={editForm.licenseNumber} onChange={event => setEditForm({ ...editForm, licenseNumber: event.target.value })} maxLength={60}/></div></div>}
          <div className="user-modal-actions"><button type="button" className="secondary-button" onClick={() => setEditingUser(null)} disabled={savingEdit}>Cancelar</button><button type="submit" className="primary-button" disabled={savingEdit}>{savingEdit ? "Guardando…" : "Guardar cambios"}</button></div>
        </form>
      </section>
    </div>}
  </div>;
}
function Dashboard({ user, setView, notify, onBook }) {
  const [stats, setStats] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api("/api/dashboard"), api("/api/appointments")])
      .then(([summary, list]) => { setStats(summary); setAppointments(list); })
      .catch((error) => notify(error.message, "error"))
      .finally(() => setLoading(false));
  }, []);

  const upcoming = appointments.filter((appointment) => !["completed", "cancelled"].includes(appointment.status)).slice(0, 4);
  const firstName = user.name.split(" ")[0];
  const copy = {
    patient: { kicker: "TU ESPACIO DE SALUD", intro: "Tus citas, orientación y atención virtual en un solo lugar.", appointments: "Tus próximas citas", quick: "Accesos para ti", bottom: "Solo puedes consultar tu propia información." },
    doctor: { kicker: "ESPACIO DEL PROFESIONAL", intro: "Tu agenda y la atención de tus pacientes, organizadas.", appointments: "Próximas atenciones", quick: "Herramientas clínicas", bottom: "Tu acceso está limitado a tu agenda y pacientes asignados." },
    admin: { kicker: "CENTRO DE OPERACIONES", intro: "Una vista clara de la actividad y los servicios de la clínica.", appointments: "Agenda de la clínica", quick: "Administración", bottom: "Consulta los indicadores y el directorio general." }
  }[user.role] || { kicker: "MEDICARE CLOUD", intro: "Atención conectada en un solo espacio.", appointments: "Próximas citas", quick: "Accesos rápidos", bottom: "Información de tu cuenta." };

  const statCards = user.role === "patient" ? [
    { label: "Mis citas", value: stats?.appointments, note: "Atenciones registradas", icon: CalendarDays, tone: "blue" },
    { label: "Orientaciones", value: stats?.triages, note: "Respuestas enviadas", icon: ClipboardList, tone: "purple" },
    { label: "Videoconsultas", value: stats?.consultations, note: "Sesiones registradas", icon: Video, tone: "green" }
  ] : user.role === "doctor" ? [
    { label: "Citas asignadas", value: stats?.appointments, note: "En mi agenda", icon: CalendarDays, tone: "blue" },
    { label: "Pacientes", value: stats?.patients, note: "Con cita conmigo", icon: Users, tone: "purple" },
    { label: "Orientaciones", value: stats?.triages, note: "De mis pacientes", icon: ClipboardList, tone: "green" },
    { label: "Videoconsultas", value: stats?.consultations, note: "Sesiones registradas", icon: Video, tone: "blue" }
  ] : [
    { label: "Citas totales", value: stats?.appointments, note: "En toda la clínica", icon: CalendarDays, tone: "blue" },
    { label: "Pacientes", value: stats?.patients, note: "Cuentas registradas", icon: UserRound, tone: "purple" },
    { label: "Profesionales", value: stats?.doctors, note: "Cuentas médicas", icon: Stethoscope, tone: "green" },
    { label: "Orientaciones", value: stats?.triages, note: "En toda la clínica", icon: ClipboardList, tone: "blue" }
  ];

  const quickLinks = user.role === "patient" ? [
    ["Reservar cita", "Elige profesional y horario", "booking", CalendarCheck, "blue"],
    ["Mi orientación", "Comparte cómo te sientes", "triage", ClipboardList, "purple"],
    ["Mis videoconsultas", "Consulta tus sesiones", "consultations", Video, "green"]
  ] : user.role === "doctor" ? [
    ["Abrir mi agenda", "Revisar y actualizar citas", "appointments", CalendarDays, "blue"],
    ["Revisar orientaciones", "Leer respuestas asignadas", "triage", ClipboardList, "purple"],
    ["Atención virtual", "Abrir una sesión asignada", "consultations", Video, "green"]
  ] : [
    ["Directorio de usuarios", "Pacientes y profesionales", "users", Users, "blue"],
    ["Supervisar citas", "Agenda y estados", "appointments", CalendarDays, "purple"],
    ["Revisar orientaciones", "Registros de la clínica", "triage", ClipboardList, "green"],
    ["Videoconsultas", "Sesiones registradas", "consultations", Video, "blue"]
  ];
  const heroAction = user.role === "patient"
    ? <button className="primary-button" onClick={onBook}><Plus size={17}/> Reservar cita</button>
    : user.role === "doctor"
      ? <button className="primary-button" onClick={() => setView("appointments")}><CalendarDays size={17}/> Ver agenda</button>
      : <button className="primary-button" onClick={() => setView("users")}><Users size={17}/> Ver usuarios</button>;

  return <div className="page-content dashboard-page">
    <section className={`dashboard-hero dashboard-hero-${user.role}`}>
      <div className="dashboard-hero-copy">
        <div className="hero-kicker"><span className="hero-kicker-dot"/>{copy.kicker}<span className="hero-kicker-divider"/> <CalendarDays size={14}/>{new Intl.DateTimeFormat("es-PE", { dateStyle: "long" }).format(new Date())}</div>
        <h1>Hola, {firstName}<span className="wave">✦</span></h1>
        <p>{copy.intro}</p>
        <div className="hero-actions">{heroAction}<span className="hero-secure"><ShieldCheck size={16}/> Acceso según tu perfil</span></div>
        <div className="hero-feature-pills"><span><CalendarCheck size={15}/>Agenda</span><span><HeartPulse size={15}/>Orientación</span><span><Video size={15}/>Atención virtual</span></div>
      </div>
      <div className="dashboard-artwork"><CareArtwork/><div className="art-float-card art-card-top"><span className="art-card-check"><Check size={14}/></span><span><strong>Atención conectada</strong><small>Tu espacio está organizado</small></span></div><div className="art-float-card art-card-bottom"><span className="art-card-icon"><CalendarDays size={16}/></span><span><strong>{statCards[0].label}</strong><small>{loading ? "Consultando…" : `${stats?.appointments ?? appointments.length} registradas`}</small></span></div></div>
    </section>
    <div className="dashboard-section-heading"><div><span className="section-eyebrow">RESUMEN</span><h2>{user.role === "patient" ? "Tu actividad" : user.role === "doctor" ? "Resumen de atención" : "Indicadores de la clínica"}</h2></div><span className="period-chip"><Activity size={14}/> Actualizado al consultar</span></div>
    <div className={`stats-grid ${statCards.length > 3 ? "stats-grid-four" : ""}`}>{statCards.map((item) => { const Icon = item.icon; return <div className="stat-card" key={item.label}><div className="stat-top"><span>{item.label}</span><div className={`stat-icon ${item.tone}`}><Icon size={19} strokeWidth={1.9}/></div></div><div className="stat-value">{loading ? "…" : item.value ?? 0}</div><div className="stat-note"><span className="stat-note-dot"/>{item.note}</div></div>; })}</div>
    <div className="content-grid">
      <section className="panel appointments-panel"><div className="panel-heading"><div><span className="section-eyebrow">AGENDA</span><h2>{copy.appointments}</h2><p>{user.role === "patient" ? "Atenciones asociadas a tu cuenta" : user.role === "doctor" ? "Pacientes y horarios asignados" : "Próximas atenciones registradas"}</p></div><button className="text-button" onClick={() => setView("appointments")}>Ver agenda <ArrowUpRight size={14}/></button></div>{loading ? <div className="empty-state">Cargando citas…</div> : upcoming.length ? <div className="appointment-list">{upcoming.map((appointment) => <AppointmentRow key={appointment.id} item={appointment} user={user}/>)}</div> : <div className="empty-state"><CalendarDays size={25}/><strong>Sin citas pendientes</strong><span>{user.role === "patient" ? "Cuando solicites una cita, aparecerá aquí." : "No hay próximas citas para mostrar."}</span></div>}</section>
      <section className="panel quick-panel"><div className="panel-heading"><div><span className="section-eyebrow">ACCESO RÁPIDO</span><h2>{copy.quick}</h2></div></div>{quickLinks.map(([title, description, destination, Icon, tone]) => <button className="quick-link" key={destination} onClick={() => destination === "booking" ? onBook() : setView(destination)}><span className={`quick-icon ${tone}`}><Icon size={19}/></span><span><strong>{title}</strong><small>{description}</small></span><ArrowUpRight size={16}/></button>)}</section>
    </div>
    <div className="bottom-info"><div><ShieldCheck size={17}/><span><strong>Acceso según tu perfil</strong><small>{copy.bottom}</small></span></div><div><LockKeyhole size={17}/><span><strong>Información protegida</strong><small>Acceso restringido según tu perfil.</small></span></div></div>
  </div>;
}

function Appointments({ user, notify, openBookingOnLoad, onBookingHandled }) {
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showBooking, setShowBooking] = useState(false);
  const [filter, setFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");

  async function load() {
    try {
      const a = await api("/api/appointments");
      setAppointments(a);
    } catch (e) { notify(e.message, "error"); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (openBookingOnLoad) {
      setShowBooking(true);
      onBookingHandled();
    }
  }, [openBookingOnLoad, onBookingHandled]);

  const visible = appointments.filter(a => (filter === "all" || a.status === filter) && `${a.patient_name} ${a.doctor_name} ${a.reason}`.toLowerCase().includes(searchTerm.toLowerCase()));
  async function updateStatus(id, status) {
    try {
      await api(`/api/appointments/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
      notify("El estado de la cita fue actualizado.");
      await load();
    } catch (e) { notify(e.message, "error"); }
  }

  return <div className="page-content">
    <div className="page-title-row"><div><div className="page-kicker">GESTIÓN DE ATENCIONES</div><h1>{user.role === "patient" ? "Mis citas" : user.role === "doctor" ? "Agenda médica" : "Gestión de citas"}</h1><p>{user.role === "patient" ? "Revisa tus citas programadas y el historial de atención." : user.role === "doctor" ? "Consulta los pacientes asignados y actualiza su atención." : "Supervisa todas las citas y su estado en la clínica."}</p></div>{user.role === "patient" && <button className="primary-button" onClick={() => setShowBooking(true)}><Plus size={17}/> Reservar cita</button>}</div>
    <section className="panel table-panel">
      <div className="panel-heading table-heading"><div><h2>{user.role === "patient" ? "Mis citas" : user.role === "doctor" ? "Pacientes de mi agenda" : "Todas las citas"}</h2><p>{appointments.length} {user.role === "patient" ? "citas tuyas" : user.role === "doctor" ? "citas asignadas" : "citas en la clínica"}</p></div><div className="table-tools"><div className="search-box"><Search size={15}/><input placeholder="Buscar cita..." onChange={e => setSearchTerm(e.target.value)}/></div><select className="filter-select" value={filter === "search" ? "all" : filter} onChange={e => setFilter(e.target.value)}><option value="all">Todos los estados</option><option value="scheduled">Programadas</option><option value="confirmed">Confirmadas</option><option value="in_progress">En consulta</option><option value="completed">Completadas</option><option value="cancelled">Canceladas</option></select></div></div>
      {loading ? <div className="empty-state">Cargando agenda...</div> : visible.length ? <div className="table-scroll mobile-card-list"><table className="responsive-table"><thead><tr><th>FECHA Y HORA</th>{user.role !== "patient" && <th>PACIENTE</th>}{user.role !== "doctor" && <th>PROFESIONAL</th>}<th>MOTIVO</th><th>ESTADO</th><th>ACCIÓN</th></tr></thead><tbody>{visible.map(a => <tr key={a.id}><td data-label="Fecha y hora"><strong>{formatDate(a.scheduled_at, false)}</strong><small>{new Date(a.scheduled_at).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" })}</small></td>{user.role !== "patient" && <td data-label="Paciente"><div className="person-cell"><div className="avatar avatar-tiny">{initials(a.patient_name)}</div><span>{a.patient_name}{a.patient_document_number && <small>DNI: {a.patient_document_number}</small>}</span></div></td>}{user.role !== "doctor" && <td data-label="Profesional">{a.doctor_name}</td>}<td data-label="Motivo" className="reason-cell">{a.reason}</td><td data-label="Estado"><StatusBadge status={a.status}/></td>{user.role !== "patient" ? <td data-label="Acción">{a.status === "scheduled" || a.status === "confirmed" ? <select className="row-action" defaultValue="" aria-label={`Actualizar estado de cita ${a.id}`} onChange={e => { const nextStatus = e.target.value; e.target.value = ""; if (nextStatus) updateStatus(a.id, nextStatus); }}><option value="" disabled>Actualizar</option>{a.status === "scheduled" && <option value="confirmed">Confirmar</option>}{a.status === "confirmed" && <option value="completed">Completar</option>}<option value="cancelled">Cancelar</option></select> : <span className="muted-cell">—</span>}</td> : <td data-label="Acción">{["scheduled", "confirmed"].includes(a.status) ? <button className="row-action cancel-appointment-button" onClick={() => { if (window.confirm("¿Quieres cancelar esta cita?")) updateStatus(a.id, "cancelled"); }}>Cancelar</button> : <span className="muted-cell">—</span>}</td>}</tr>)}</tbody></table></div> : <div className="empty-state"><CalendarDays size={25}/><strong>No hay citas para mostrar</strong><span>Prueba con otro filtro o reserva una cita.</span></div>}
    </section>
    <div className="table-footnote"><ShieldCheck size={14}/> Tus citas se muestran según los permisos de tu cuenta.</div>
    {showBooking && <BookingModal notify={notify} onClose={() => setShowBooking(false)} onBooked={async () => { setShowBooking(false); await load(); }}/>}
  </div>;
}

function BookingModal({ notify, onClose, onBooked }) {
  const [doctors, setDoctors] = useState([]);
  const [form, setForm] = useState({ doctorId: "", date: "", time: "10:00", reason: "" });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const closeOnEscape = event => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  useEffect(() => {
    api("/api/doctors").then((items) => {
      setDoctors(items);
      if (items[0]) setForm(current => ({ ...current, doctorId: String(items[0].id) }));
    }).catch(error => notify(error.message, "error"));
  }, []);
  async function createAppointment(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const scheduledAt = new Date(`${form.date}T${form.time}:00`).toISOString();
      await api("/api/appointments", {
        method: "POST",
        body: JSON.stringify({ doctorId: Number(form.doctorId), scheduledAt, reason: form.reason })
      });
      notify("La cita se registró correctamente.");
      await onBooked();

    } catch (e) { notify(e.message, "error"); }
    finally { setSaving(false); }
  }

  return <div className="user-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !saving) onClose(); }}>
    <section className="user-modal booking-modal" role="dialog" aria-modal="true" aria-labelledby="booking-title">
      <div className="user-modal-heading"><div><span className="page-kicker">NUEVA ATENCIÓN</span><h2 id="booking-title">Reservar cita</h2><p>Elige profesional, fecha y hora para solicitar atención.</p></div><button type="button" className="icon-button" aria-label="Cerrar reserva" disabled={saving} onClick={onClose}><X size={19}/></button></div>
      {!doctors.length && <div className="empty-state">Todavía no hay profesionales disponibles. Pide a administración que registre uno.</div>}
      <section className="booking-panel">
      <form className="booking-form" onSubmit={createAppointment}>
        <div className="field"><label>Profesional médico</label><select required value={form.doctorId} onChange={e => setForm({ ...form, doctorId: e.target.value })}>{doctors.map(d => <option value={d.id} key={d.id}>{d.name} · {d.specialty || "Medicina general"}</option>)}</select></div>
        <div className="field"><label>Fecha</label><input type="date" min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0,10)} required value={form.date} onChange={e => setForm({ ...form, date: e.target.value })}/></div>
        <div className="field"><label>Hora</label><input type="time" step="1800" required value={form.time} onChange={e => setForm({ ...form, time: e.target.value })}/></div>
        <div className="field field-wide"><label>Motivo de la cita</label><input required minLength={5} maxLength={500} placeholder="Describe brevemente el motivo de tu consulta" value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })}/></div>
        <div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button className="primary-button" disabled={saving || !doctors.length}>{saving ? "Guardando..." : "Confirmar solicitud"} <ArrowUpRight size={16}/></button></div>
      </form>
      </section>
    </section>
  </div>;
}

function Triage({ user, notify }) {
  const [appointments, setAppointments] = useState([]);
  const [records, setRecords] = useState([]);
  const [selected, setSelected] = useState("");
  const [answers, setAnswers] = useState({ breathingDifficulty: null, chestPain: null, severeBleeding: null, fever: null, painLevel: 0, symptoms: "" });
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(null);

  async function load() {
    try {
      const [a, t] = await Promise.all([api("/api/appointments"), api("/api/triage")]);
      const eligibleAppointments = a.filter(x => ["scheduled", "confirmed"].includes(x.status) && new Date(x.scheduled_at).getTime() > Date.now());
      setAppointments(eligibleAppointments);
      setRecords(t);
      const nextAppointment = eligibleAppointments.find(x => !x.triage_priority) || eligibleAppointments[0];
      setSelected(current => eligibleAppointments.some(x => String(x.id) === current) ? current : String(nextAppointment?.id || ""));
    } catch (e) { notify(e.message, "error"); }
  }
  useEffect(() => { load(); }, []);

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await api("/api/triage", { method: "POST", body: JSON.stringify({ appointmentId: Number(selected), answers }) });
      setSubmitted(result);
      notify("La orientación se guardó correctamente.");
      setAnswers({ breathingDifficulty: null, chestPain: null, severeBleeding: null, fever: null, painLevel: 0, symptoms: "" });
      await load();
    } catch (e) { notify(e.message, "error"); }
    finally { setSaving(false); }
  }

  async function markReviewed(recordId) {
    try {
      const updated = await api(`/api/triage/${recordId}/review`, { method: "PATCH", body: JSON.stringify({}) });
      setRecords(current => current.map(record => record.id === recordId ? { ...record, reviewed_at: updated.reviewed_at, reviewed_by: updated.reviewed_by } : record));
      notify("Orientación marcada como revisada.");
    } catch (error) { notify(error.message, "error"); }
  }

  const canSubmit = user.role === "patient";
  const answeredCount = [answers.breathingDifficulty, answers.chestPain, answers.severeBleeding, answers.fever].filter(value => value !== null).length;
  const formComplete = answeredCount === 4 && answers.symptoms.trim().length >= 3;
  const pageTitle = user.role === "patient" ? "Orientación inicial" : user.role === "doctor" ? "Orientaciones de pacientes" : "Registros de orientación";
  const pageDescription = user.role === "patient" ? "Cuéntale al profesional cómo te sientes antes de la atención." : user.role === "doctor" ? "Revisa las respuestas asociadas a tus citas." : "Consulta las orientaciones registradas en la clínica.";

  return <div className="page-content triage-page">
    <PageHero eyebrow={user.role === "patient" ? "TU ATENCIÓN" : user.role === "doctor" ? "REVISIÓN CLÍNICA" : "SUPERVISIÓN"} title={pageTitle} description={pageDescription} Icon={HeartPulse} tone="mint" tag={canSubmit ? "Antes de tu cita" : "Vista por rol"}/>
    {canSubmit && <div className="triage-overview">
      <div className="triage-overview-copy"><div className="triage-overview-icon"><ClipboardList size={22}/></div><div><strong>Es sencillo y toma unos minutos</strong><span>Tus respuestas ayudan a preparar la conversación con el profesional.</span></div></div>
      <div className="triage-step-list"><div><span>01</span><strong>Elige tu cita</strong></div><i/><div><span>02</span><strong>Responde</strong></div><i/><div><span>03</span><strong>Envía</strong></div></div>
    </div>}
    {canSubmit && <div className="triage-disclaimer"><div className="disclaimer-icon"><AlertTriangle size={19}/></div><div><strong>Esto no es un diagnóstico.</strong><p>Si tienes dificultad para respirar, dolor intenso en el pecho o sangrado abundante, busca atención de emergencia ahora.</p></div></div>}
    {canSubmit ? <div className="triage-layout">
      <form className="panel triage-form" onSubmit={submit}>
        <div className="triage-form-heading"><div><span className="section-eyebrow">ORIENTACIÓN DEL PACIENTE</span><h2>¿Cómo te sientes hoy?</h2><p>Responde cada pregunta según tu situación actual.</p></div><span className="triage-progress"><span>{answeredCount}</span> de 4</span></div>
        <div className="field field-appointment"><span className="field-icon"><CalendarDays size={18}/></span><label htmlFor="triage-appointment">Cita relacionada</label><select id="triage-appointment" required value={selected} onChange={e => { setSelected(e.target.value); setSubmitted(null); }}><option value="">Selecciona una cita</option>{appointments.map(a => <option value={a.id} key={a.id}>{formatDate(a.scheduled_at)} · {a.reason}</option>)}</select></div>
        <section className="question-group question-group-alert"><div className="question-group-heading"><span className="question-group-icon"><AlertTriangle size={17}/></span><div><strong>Señales importantes</strong><small>Ayúdanos a identificar si necesitas atención rápida.</small></div></div>
          <TriageQuestion number="01" title="¿Tienes dificultad para respirar?" description="Falta de aire o respiración muy dificultosa." value={answers.breathingDifficulty} onChange={value => setAnswers({ ...answers, breathingDifficulty: value })}/>
          <TriageQuestion number="02" title="¿Tienes dolor intenso en el pecho?" description="Dolor o presión fuerte en el pecho." value={answers.chestPain} onChange={value => setAnswers({ ...answers, chestPain: value })}/>
          <TriageQuestion number="03" title="¿Tienes un sangrado abundante?" description="Sangrado que no se detiene o es abundante." value={answers.severeBleeding} onChange={value => setAnswers({ ...answers, severeBleeding: value })}/>
        </section>
        <section className="question-group question-group-general"><div className="question-group-heading"><span className="question-group-icon"><Activity size={17}/></span><div><strong>Otros síntomas</strong><small>Completa los detalles de cómo te sientes.</small></div></div>
          <TriageQuestion number="04" title="¿Has tenido fiebre recientemente?" description="Temperatura elevada durante los últimos días." value={answers.fever} onChange={value => setAnswers({ ...answers, fever: value })}/>
          <div className="pain-card"><div className="pain-card-copy"><span className="pain-card-icon"><Activity size={18}/></span><div><strong>¿Qué nivel de dolor sientes?</strong><small>0 es ningún dolor y 10 es el máximo.</small></div></div><div className="pain-scale"><div className="pain-value">{answers.painLevel}<small>/ 10</small></div><input aria-label="Nivel de dolor del 0 al 10" type="range" min="0" max="10" value={answers.painLevel} onChange={e => setAnswers({ ...answers, painLevel: Number(e.target.value) })}/><div className="scale-labels"><span>Sin dolor</span><span>Dolor máximo</span></div></div></div>
          <div className="field symptoms-field"><label htmlFor="triage-symptoms">Cuéntanos brevemente qué sientes</label><textarea id="triage-symptoms" required minLength={3} maxLength={1000} rows="3" placeholder="Por ejemplo: desde cuándo comenzó y cómo te afecta…" value={answers.symptoms} onChange={e => setAnswers({ ...answers, symptoms: e.target.value })}/></div>
        </section>
        <div className="triage-submit-row"><div className={formComplete ? "triage-ready" : "triage-incomplete"}><span>{formComplete ? <Check size={14}/> : `${answeredCount}/4`}</span>{formComplete ? "Listo para enviar" : "Responde las preguntas y describe tus síntomas"}</div><button className="primary-button" disabled={saving || !selected || !formComplete}>{saving ? "Guardando…" : "Enviar orientación"}<ArrowUpRight size={16}/></button></div>
      </form>
      <aside className="panel triage-side">
        <div className="triage-guide-art"><div className="guide-orbit"/><div className="guide-heart"><HeartPulse size={27}/></div><span className="guide-bubble bubble-one"><Check size={13}/></span><span className="guide-bubble bubble-two"><Plus size={13}/></span></div>
        <span className="section-eyebrow">GUÍA RÁPIDA</span><h3>¿Qué ocurre con tus respuestas?</h3><p>Se guardan junto a la cita para que tu profesional pueda revisarlas.</p>
        <div className="triage-guide-steps"><div><span className="guide-step-number">1</span><span><strong>Se registra tu orientación</strong><small>Queda asociada a la cita que elegiste.</small></span></div><div><span className="guide-step-number">2</span><span><strong>Tu profesional la revisa</strong><small>Sirve como contexto para la atención.</small></span></div><div><span className="guide-step-number">3</span><span><strong>Conversan en la consulta</strong><small>El profesional realiza la evaluación.</small></span></div></div>
        <div className="triage-safety-note"><ShieldCheck size={16}/><span>La plataforma no reemplaza la evaluación médica.</span></div>
      </aside>
    </div> : <section className="panel table-panel triage-records-panel"><div className="panel-heading"><div><span className="section-eyebrow">RESPUESTAS REGISTRADAS</span><h2>Orientaciones</h2><p>{user.role === "doctor" ? "Respuestas de pacientes asignados a tu agenda." : "Registros de orientación de la clínica."}</p></div><span className="soft-pill"><ShieldCheck size={14}/> Acceso por rol</span></div>{records.length ? <div className="table-scroll mobile-card-list"><table className="responsive-table"><thead><tr><th>PACIENTE</th><th>FECHA</th><th>PRIORIDAD</th><th>RESUMEN</th><th>SEGUIMIENTO</th></tr></thead><tbody>{records.map(r => <tr key={r.id}><td data-label="Paciente">{r.patient_name}</td><td data-label="Fecha">{formatDate(r.created_at)}</td><td data-label="Prioridad"><PriorityBadge priority={r.priority}/></td><td data-label="Resumen" className="reason-cell">{r.summary}</td><td data-label="Seguimiento">{r.reviewed_at ? <span className="triage-review-status reviewed-status"><Check size={13}/> Revisado <small>{formatDate(r.reviewed_at, false)}</small></span> : <button type="button" className="account-action triage-review-action" onClick={() => markReviewed(r.id)}>Marcar revisado</button>}</td></tr>)}</tbody></table></div> : <div className="empty-state"><ClipboardList size={25}/><strong>No hay orientaciones registradas</strong><span>Las respuestas aparecerán aquí cuando un paciente las envíe.</span></div>}</section>}
    {submitted && <div className={`triage-result ${submitted.priority}`}><div className="result-icon">{submitted.priority === "urgent" ? <AlertTriangle size={20}/> : <Check size={20}/>}</div><div><strong>Orientación guardada</strong><p>{submitted.summary}</p></div></div>}
    {canSubmit && <section className="panel previous-triages"><div className="panel-heading"><div><span className="section-eyebrow">HISTORIAL</span><h2>Mis orientaciones recientes</h2></div></div>{records.length ? records.map(r => <div className="triage-record-row" key={r.id}><div><strong>{formatDate(r.created_at)}</strong><small>{r.summary}</small><small className={`patient-triage-followup ${r.reviewed_at ? "" : "pending"}`}>{r.reviewed_at ? `Revisado el ${formatDate(r.reviewed_at, false)}` : "Pendiente de revisión clínica"}</small></div><PriorityBadge priority={r.priority}/></div>) : <div className="empty-inline">Aún no has enviado orientaciones.</div>}</section>}
  </div>;
}

function TriageQuestion({ number, title, description, value, onChange }) {
  return <div className="triage-question-row"><div className="triage-question-copy"><span className="question-number">{number}</span><span><strong>{title}</strong><small>{description}</small></span></div><YesNo value={value} onChange={onChange}/></div>;
}

function Consultations({ user, notify }) {
  const [appointments, setAppointments] = useState([]);
  const [consultations, setConsultations] = useState([]);
  const [activeRoom, setActiveRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [elapsed, setElapsed] = useState(0);

  async function load() {
    try {
      const [a, c] = await Promise.all([api("/api/appointments"), api("/api/consultations")]);
      setAppointments(a);
      setConsultations(c);
      const active = c.find(x => x.status === "in_progress");
      if (user.role !== "admin" && active) setActiveRoom(active);
    } catch (e) { notify(e.message, "error"); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!activeRoom?.started_at) return;
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - new Date(activeRoom.started_at).getTime()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [activeRoom]);

  const available = appointments.filter(a => !a.consultation_id && ["scheduled", "confirmed"].includes(a.status));
  async function start(appointmentId) {
    try {
      const room = await api("/api/consultations", { method: "POST", body: JSON.stringify({ appointmentId }) });
      notify("Videoconsulta iniciada.");
      await load();
      setActiveRoom(room);
    } catch (e) { notify(e.message, "error"); }
  }
  async function end() {
    if (!activeRoom) return;
    try {
      await api(`/api/consultations/${activeRoom.id}/end`, { method: "PATCH" });
      notify("La videoconsulta finalizó.");
      setActiveRoom(null);
      await load();
    } catch (e) { notify(e.message, "error"); }
  }

  if (activeRoom) return <div className="page-content">
    <div className="page-title-row"><div><div className="page-kicker">SALA DE ATENCIÓN VIRTUAL</div><h1>Videoconsulta</h1><p>Sesión asociada a tu cita.</p></div><span className="live-pill"><i/> SESIÓN ACTIVA</span></div>
    <VideoCall room={activeRoom} user={user} onEnd={end} onClosed={() => { setActiveRoom(null); load(); }}/>
  </div>;

  return <div className="page-content">
    <div className="page-title-row"><div><div className="page-kicker">ATENCIÓN A DISTANCIA</div><h1>{user.role === "patient" ? "Mis videoconsultas" : user.role === "doctor" ? "Atención virtual" : "Monitoreo de videoconsultas"}</h1><p>{user.role === "patient" ? "Consulta el estado de tus sesiones." : user.role === "doctor" ? "Inicia una sesión para una cita asignada." : "Vista de solo lectura de las sesiones registradas."}</p></div><span className="soft-pill"><Video size={14}/> {user.role === "admin" ? "Supervisión" : "Sala de atención"}</span></div>
    <div className="video-intro"><div className="video-intro-icon"><Video size={24}/></div><div><strong>Videoconsulta</strong><p>La sala conecta al paciente y al profesional mediante cámara y micrófono. Ambos deben permitir su uso en el navegador.</p></div></div>
    {user.role === "doctor" && <section className="panel available-panel"><div className="panel-heading"><div><h2>Citas disponibles para iniciar</h2><p>Selecciona una cita de tu agenda para iniciar la atención.</p></div></div>{loading ? <div className="empty-state">Cargando...</div> : available.length ? available.map(a => <div className="consultation-row" key={a.id}><div className="consultation-calendar"><Video size={18}/></div><div className="consultation-copy"><strong>{a.patient_name}</strong><span>{formatDate(a.scheduled_at)} · {a.reason}</span></div><StatusBadge status={a.status}/><button className="primary-button small-button" onClick={() => start(a.id)}><Play size={14}/> Iniciar</button></div>) : <div className="empty-state"><CalendarDays size={25}/><strong>No hay citas disponibles</strong><span>Las citas activas aparecerán aquí.</span></div>}</section>}
    {user.role === "admin" && <section className="panel available-panel"><div className="panel-heading"><div><h2>Sesiones de toda la clínica</h2><p>Monitoreo de solo lectura; el administrador no inicia ni finaliza consultas.</p></div></div>{loading ? <div className="empty-state">Cargando sesiones...</div> : consultations.length ? consultations.map(c => <div className="consultation-row" key={c.id}><div className="consultation-calendar"><Video size={18}/></div><div className="consultation-copy"><strong>{c.patient_name} · {c.doctor_name}</strong><span>{formatDate(c.scheduled_at)} · Sala {c.room_code}</span></div><StatusBadge status={c.status === "in_progress" ? "in_progress" : c.status === "completed" ? "completed" : "scheduled"}/></div>) : <div className="empty-state"><Video size={25}/><strong>No hay sesiones registradas</strong><span>Las videoconsultas de la clínica aparecerán aquí.</span></div>}</section>}
    {user.role === "patient" && <section className="panel available-panel"><div className="panel-heading"><div><h2>Estado de mis videoconsultas</h2><p>Consulta el estado de tus sesiones.</p></div></div>{consultations.length ? consultations.map(c => <div className="consultation-row" key={c.id}><div className="consultation-calendar"><Video size={18}/></div><div className="consultation-copy"><strong>{c.doctor_name}</strong><span>{formatDate(c.scheduled_at)} · Sala {c.room_code}</span></div><StatusBadge status={c.status === "in_progress" ? "in_progress" : "completed"}/>{c.status === "in_progress" && <button className="primary-button small-button" onClick={() => setActiveRoom(c)}>Entrar a la sala</button>}</div>) : <div className="empty-state"><Video size={25}/><strong>Aún no hay videoconsultas</strong><span>Cuando el profesional inicie una sesión, se mostrará aquí.</span></div>}</section>}
    {user.role === "doctor" && <section className="video-steps"><div><span>01</span><strong>Seleccionar cita</strong><small>Abre una cita asignada de tu agenda.</small></div><ArrowUpRight size={17}/><div><span>02</span><strong>Iniciar sesión</strong><small>La sala queda vinculada a la cita.</small></div><ArrowUpRight size={17}/><div><span>03</span><strong>Finalizar consulta</strong><small>El estado se guarda en el sistema.</small></div></section>}
  </div>;
}

function AppointmentRow({ item, user }) {
  return <div className="appointment-row"><div className="date-tile"><strong>{new Date(item.scheduled_at).toLocaleDateString("es-PE", { day: "2-digit" })}</strong><span>{new Date(item.scheduled_at).toLocaleDateString("es-PE", { month: "short" }).replace(".", "")}</span></div><div className="appointment-copy"><strong>{user.role === "patient" ? item.doctor_name : item.patient_name}</strong><span>{item.reason}</span><small><Clock3 size={12}/> {new Date(item.scheduled_at).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" })} · {item.specialty || "Atención médica"}</small></div><StatusBadge status={item.status}/></div>;
}

function StatusBadge({ status }) {
  return <span className={`status-badge status-${status}`}><i/>{statusLabels[status] || status}</span>;
}
function PriorityBadge({ priority }) {
  return <span className={`priority-badge priority-${priority}`}><i/>{priorityLabels[priority] || priority}</span>;
}
function YesNo({ value, onChange }) {
  return <div className="yes-no"><button type="button" className={value === true ? "selected yes" : ""} onClick={() => onChange(true)}>Sí</button><button type="button" className={value === false ? "selected no" : ""} onClick={() => onChange(false)}>No</button></div>;
}
function initials(name = "") {
  return name.split(" ").filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}
function timeString(seconds) {
  const h = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}
function PhoneIcon() { return <span className="phone-glyph">☎</span>; }

export default App;
