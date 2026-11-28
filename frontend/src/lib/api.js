export async function api(path, options = {}) {
  const token = localStorage.getItem("medicare_token");
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  let response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch {
    throw new Error("No se pudo conectar con la plataforma. Revisa tu conexión e inténtalo nuevamente.");
  }
  const data = response.status === 204 ? null : await response.json().catch(() => ({}));

  if (!response.ok) {
    const rawMessage = String(data?.message || "");
    const technicalMessage = /AWS|S3|CORS|IAM|Cognito|CloudWatch|PostgreSQL|Postgres|TOTP|TURN|ICE|SQL|JWT|bucket|AccessDenied|Signature|ECONN|ENOTFOUND|stack trace|certificate|TLS|SSL/i.test(rawMessage);
    if (response.status >= 500 || technicalMessage) {
      throw new Error("No se pudo completar la solicitud. Inténtalo nuevamente más tarde.");
    }
    if (/^Ruta no encontrada:/i.test(rawMessage)) {
      throw new Error("No encontramos la información solicitada.");
    }
    throw new Error(rawMessage || "No se pudo completar la solicitud.");
  }
  return data;
}

export function formatDate(value, includeTime = true) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("es-PE", {
    dateStyle: "medium",
    ...(includeTime ? { timeStyle: "short" } : {})
  }).format(new Date(value));
}

export function roleLabel(role) {
  return ({ patient: "Paciente", doctor: "Profesional médico", admin: "Administrador" })[role] || role;
}
