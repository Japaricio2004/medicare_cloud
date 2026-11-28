# MediCare Cloud

Aplicación de telemedicina con React, Express y PostgreSQL. El frontend se sirve en el puerto **5173** y la API en el **4000**. Este repositorio contiene la aplicación; el despliegue en AWS y la red híbrida los configurarás por separado.

## Funciones y perfiles

| Perfil | Funciones |
| --- | --- |
| Paciente | Crear cuenta con DNI, revisar y reservar citas, cancelar citas futuras, enviar y revisar triajes, entrar a su videoconsulta, consultar documentos y resúmenes de atención compartidos, y configurar MFA. |
| Profesional médico | Revisar su agenda y los pacientes asignados, consultar DNI y triajes, actualizar citas, iniciar/finalizar videoconsultas, registrar y compartir el resumen de atenciones finalizadas, cargar documentos autorizados y configurar MFA. |
| Administrador | Ver indicadores, citas, triajes y sesiones; crear/editar/suspender cuentas de pacientes y profesionales; revisar auditoría y estado de servicios, gestionar documentos y configurar MFA. No puede entrar a una llamada clínica. |

Las consultas de datos y las acciones están restringidas también en la API, no solo en la interfaz.

## Despliegue en AWS

Docker Compose es para desarrollo local. Para preparar la arquitectura AWS con ECS Fargate, RDS, S3 y CloudFront, sigue la [guía de despliegue AWS](deploy/aws/README.md), que separa los pasos obligatorios de los pendientes para operación real. El repositorio no crea recursos ni reemplaza las integraciones externas pendientes.

### Estado de verificación

- **Entorno local:** frontend, API y PostgreSQL se levantaron con Docker Compose; se comprobó que la API responde y se conecta a la base.
- **Vistas y funciones locales:** se revisaron los menús de paciente, médico y administrador, además de registro e inicio de sesión, citas, triaje, videoconsulta WebRTC, notas clínicas, documentos locales, notificaciones, auditoría y MFA TOTP.
- **AWS:** este proyecto aún no está desplegado ni conectado a recursos de una cuenta AWS. El funcionamiento local no valida RDS, S3/KMS, ECS, CloudFront, Cognito ni Amazon Chime en AWS.
- **Integraciones clínicas:** HIS/HCE, PACS/DICOMweb y VPN requieren datos y acceso de la clínica, desarrollo del conector y pruebas conjuntas. Los respaldos AWS también deben configurarse y restaurarse desde la cuenta.

Para publicar una demo, sigue la [lista priorizada de despliegue](deploy/aws/README.md). Para uso clínico real, completa también los requisitos de seguridad, recuperación e integración externa de esa guía.

## Configuración externa pendiente para el despliegue

El código y Docker Compose no crean estos recursos ni pueden inventar los datos que pertenecen a AWS, al dominio o a las clínicas. Reúne y configura lo siguiente antes de considerar completo el despliegue:

| Parte | Dato o recurso que falta | Quién lo proporciona o configura |
| --- | --- | --- |
| Cuenta AWS | Cuenta y región elegidas, presupuesto y alertas de gasto. | Administración de la cuenta AWS. |
| Red de AWS | VPC, CIDR, subredes privadas y públicas, grupos de seguridad y salida de red para ECS. | Equipo que administra AWS. |
| Base de datos | RDS PostgreSQL, endpoint, base, usuario y contraseña; TLS y acceso privado desde ECS. La contraseña y `DATABASE_URL` van en Secrets Manager. | Equipo que administra AWS. |
| Aplicación | Repositorio ECR, roles de ejecución y de tarea, servicio ECS Fargate, ALB y health check. | Equipo que administra AWS. |
| Archivos | Buckets S3 separados para frontend y documentos, región, clave KMS, bloqueo público, CORS e IAM. | Equipo que administra AWS. |
| Dominio y HTTPS | Dominio, certificado, distribución CloudFront, DNS, origen `/api/*` hacia el ALB y `FRONTEND_ORIGIN` exacto. | Administrador del dominio y equipo AWS. |
| Videoconsulta | Para Chime: regiones compatibles y permisos IAM. Para WebRTC en redes restrictivas: servidor TURN, dirección y secreto compartido. | Equipo AWS o proveedor de TURN. |
| HIS/HCE de cada clínica | URL del entorno de pruebas y de producción, estándar y versión (por ejemplo, FHIR o HL7), autenticación, lista de IP permitidas, mapeo de campos, datos sintéticos de prueba y contacto técnico. Además del acceso, falta desarrollar y validar el conector. | TI del proveedor o de la clínica. |
| PACS de cada clínica | Endpoint PACS/DICOMweb, servicios habilitados (QIDO-RS, WADO-RS o STOW-RS), autenticación, permisos de red y estudio de prueba no real. La carga de un DICOM en MediCare Cloud no conecta por sí sola con el PACS. | TI de la clínica o del proveedor PACS. |
| VPN entre AWS y clínica | IP pública del gateway de la clínica, CIDR local y de VPC, rutas, parámetros IPSec/IKE, reglas de firewall, método de enrutamiento y ventana de pruebas. Intercambiar la clave compartida por un canal seguro; nunca subirla a GitHub. | Administradores de red de ambos lados. |
| Operación y recuperación | Retención de logs y alarmas CloudWatch, CloudTrail, GuardDuty, WAF si corresponde, plan AWS Backup y una restauración comprobada. | Equipo que administra AWS. |
| Uso de datos clínicos | Aprobación de la clínica, responsables de atención y privacidad, finalidad, permisos, retención y revisión de seguridad antes de cargar datos reales. | Organización clínica y responsables designados. |

Para obtener los valores: la consola de RDS muestra el endpoint de PostgreSQL; ECS y el ALB muestran el estado y el DNS del servicio; S3 y KMS muestran los nombres e identificadores de los recursos; CloudFront proporciona un dominio HTTPS inicial. Las URL, credenciales y especificaciones de HIS/HCE, PACS y VPN las entrega cada clínica o su proveedor. Los detalles paso a paso están en [deploy/aws/README.md](deploy/aws/README.md).

Antes de desplegar, guarda los secretos de producción en Secrets Manager, ejecuta la migración de base de datos, crea una cuenta administradora propia y mantén `SEED_SAMPLE_ACCOUNTS=false`. Prueba con datos ficticios. HIS/HCE, PACS y VPN requieren acceso real al entorno de la clínica, desarrollo del conector y pruebas conjuntas; no están activos por aparecer en el diagrama.

## Arranque con Docker Compose

1. Este repositorio incluye backend/.env con configuración académica/local. Si no está presente, copia backend/.env.example a backend/.env; nunca uses esos valores en AWS.
2. Cambia `JWT_SECRET` por una cadena aleatoria larga. Configura `ADMIN_NAME`, `ADMIN_EMAIL` y `ADMIN_PASSWORD` (mínimo 12 caracteres) con datos propios.
3. Ejecuta `docker compose up --build -d` desde esta carpeta.
4. Comprueba `docker compose ps`: `db`, `api` y `web` deben estar saludables.
5. Abre <http://localhost:5173>. La configuración inicial crea una cuenta de administrador y dos médicos. El paciente ingresa con su DNI de ocho dígitos; una cuenta antigua sin DNI válido puede usar su correo.
6. Desde **Usuarios** puedes crear más profesionales o administrar las cuentas ya cargadas. El usuario de personal es la parte de su correo anterior al símbolo @; la contraseña inicial la establece administración. El paciente puede registrarse desde la página de acceso.

### Accesos de las cuentas que ya están en esta base local

Estos datos corresponden a las cuentas locales existentes y sirven para revisar cada vista:

| Perfil | Usuario o DNI | Contraseña |
| --- | --- | --- |
| Administrador | admin | Demo123! |
| Médica | doctora | Demo123! |
| Médico | doctor2 | Demo123! |
| Paciente (Andrea Torres) | 90000001 | Demo123! |
| Paciente (Luis Mendoza) | 90000002 | Demo123! |

Para las cuentas de personal, el usuario se forma con el texto del correo anterior al símbolo @. Para el paciente, el correo se conserva como dato de contacto y el ingreso se hace con el DNI. Al registrar una cuenta nueva, usa el DNI y contraseña que se definieron en ese registro.

En el acceso, el selector solo elige el formulario de paciente o de personal; no cambia el rol de la cuenta. Cada persona inicia sesión con sus propios datos y ve los módulos que corresponden a su rol. Para pasar de paciente a médico o administrador, pulsa **Cerrar sesión** e ingresa con las credenciales de la cuenta creada por administración. La cuenta del primer administrador se define con `ADMIN_EMAIL` y `ADMIN_PASSWORD`.

Compose inicializa las tablas, crea el administrador configurado y carga las cuentas y citas de ejemplo cuando SEED_SAMPLE_ACCOUNTS=true. La carga es idempotente y no cambia contraseñas existentes. Para una base local nueva usando backend/.env.example, el acceso inicial es admin / MediCareAdmin123!; los médicos usan doctora o doctor2 / Demo123!. En la base local actual, el administrador existente conserva admin / Demo123!. Antes de cualquier despliegue compartido o en AWS, cambia las credenciales de ejemplo y configura SEED_SAMPLE_ACCOUNTS=false.

Para ver logs: `docker compose logs -f api web`. Para detener: `docker compose down` (conserva la base). **No ejecutes `docker compose down -v` si deseas conservar los datos.**

## Desarrollo sin frontend en Docker

Con Docker Desktop disponible y `backend/.env` configurado:

```powershell
npm install
npm run db:up
npm run db:init
npm run admin:bootstrap
npm run seed
npm run dev
```

Vite abre en <http://localhost:5173> y la API en <http://localhost:4000>. No ejecutes este modo al mismo tiempo que el conjunto completo de Compose porque usarían los mismos puertos. `npm run build` genera `frontend/dist`.

## Flujo completo de una atención

1. El paciente se registra con nombre, DNI de ocho dígitos, correo y contraseña, e inicia sesión. No se solicita teléfono en este formulario.
2. El administrador crea una cuenta profesional.
3. Desde **Mis citas**, el paciente pulsa **Reservar cita**; el formulario se abre en un modal, sin añadir una opción al sidebar. La reserva usa intervalos de 30 minutos y rechaza cruces de horario del médico o del paciente, incluso si llegan solicitudes simultáneas.
4. El paciente completa su orientación de triaje para la cita.
5. El médico revisa su agenda y el triaje, y confirma la cita.
6. El médico inicia la sala desde **Atención virtual**.
7. El paciente entra desde **Mis videoconsultas** en otro navegador o dispositivo.
8. Ambos conceden permisos de cámara y micrófono. Pueden silenciar o apagar su propia cámara.
9. El médico finaliza la consulta. La sala deja de aceptar señalización y la cita cambia de estado.
10. El médico puede registrar un resumen, una evaluación y un plan de seguimiento en **Notas clínicas**. Al compartirlo, el paciente lo ve en **Mi historial**; los borradores solo son visibles para el médico asignado.

La sala transmite audio y video por WebRTC; no graba la conversación. La API solo permite intercambiar señales a los dos participantes de la cita.

## Seguridad de cuenta y MFA

La plataforma soporta MFA TOTP por cuenta (por ejemplo, una app autenticadora). Genera una clave de cifrado privada para `MFA_ENCRYPTION_KEY` con `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` y guárdala en `backend/.env`; no uses el valor de ejemplo. Entra a **Seguridad**, escanea el QR y guarda los códigos de recuperación que se muestran una sola vez. Los secretos se cifran con AES-256-GCM.

Esta función MFA pertenece al login actual de la aplicación. **Amazon Cognito no está integrado**; para que coincida con el diagrama AWS habría que migrar/probar el flujo de identidad y activar las políticas MFA en Cognito al desplegar.

## Documentos médicos y S3

El módulo acepta PDF, JPG, PNG y DICOM. En Docker local, los archivos se guardan en un volumen persistente y se pueden consultar desde los perfiles autorizados. En AWS, el mismo módulo usa S3 con cargas firmadas. La API valida rol, relación médico-paciente, tamaño y firma del archivo, y registra las cargas en auditoría. Los documentos no se borran desde la interfaz.

La API valida tamaño, tipo declarado y firma básica del archivo, pero todavía no ejecuta análisis antivirus. Antes de uso clínico, agrega una etapa de cuarentena/análisis (por ejemplo, evento S3 hacia Lambda con antivirus) y permite descargas solo después de marcar el objeto limpio.

Para AWS, configura MEDICAL_DOCUMENTS_STORAGE=s3, AWS_REGION, MEDICAL_DOCUMENTS_BUCKET y, opcionalmente, MEDICAL_DOCUMENTS_KMS_KEY_ID en la API. Configura el task role ECS para permitir s3:PutObject y s3:GetObject (HeadObject queda autorizado mediante s3:GetObject) en medical/* y el uso de la clave KMS. El bucket debe bloquear acceso público, exigir cifrado SSE-KMS, habilitar versionado y limitar CORS al dominio HTTPS de la app.

En Docker local también se pueden guardar y consultar archivos DICOM en el volumen de la aplicación. Para conectarlos a un PACS/DICOMweb aún se necesita la modalidad, el endpoint, la autenticación, los permisos de red/VPN y el contrato de la clínica.

## Conectividad de video y TURN

En `localhost`, el navegador permite cámara y micrófono. En un dominio remoto se necesita **HTTPS**. STUN puede conectar algunos pares, pero redes corporativas, móviles y NAT restrictivos requieren un servidor TURN accesible desde ambos participantes.

El backend ya tiene `GET /api/consultations/:id/ice`. Si configuras `TURN_URL` y `TURN_SHARED_SECRET` en `backend/.env`, entrega credenciales TURN de una hora únicamente a los participantes de una consulta activa. El secreto compartido permanece en el servidor; no se compila dentro del frontend. El formato de credenciales sigue la [TURN REST API de coturn](https://github.com/coturn/coturn/blob/master/README.turnserver). Sin esas variables, devuelve solo STUN.

Para conectar coturn en tu infraestructura:

1. Instala coturn en una máquina con IP pública o publicación correcta de puertos. Define un `realm`, `use-auth-secret` y un `static-auth-secret` aleatorio. Usa **el mismo secreto** como `TURN_SHARED_SECRET` del backend.
2. Publica el puerto de escucha TURN (normalmente 3478 UDP/TCP) y el rango de puertos de retransmisión elegido. Configura `external-ip` si hay NAT. Para `turns:` necesitas TLS y certificados válidos.
3. En el backend establece, por ejemplo, `TURN_URL=turn:turn.tudominio.pe:3478?transport=udp,turn:turn.tudominio.pe:3478?transport=tcp`. Reinicia la API.
4. Prueba con dos dispositivos en redes diferentes. Una prueba en la misma computadora **no demuestra** que TURN funciona.

Consulta la [configuración oficial de coturn](https://github.com/coturn/coturn/blob/master/examples/etc/turnserver.conf) para los nombres de opciones y las reglas de red. La URL, IP pública, DNS, certificados y puertos dependen de tu despliegue AWS; no se pueden fijar correctamente desde este repositorio local.

### Amazon Chime SDK en AWS

La aplicación puede usar dos proveedores de videollamada. En desarrollo local `VIDEO_PROVIDER=webrtc` usa WebRTC y señalización en la API. Para el diagrama de AWS configura `VIDEO_PROVIDER=chime` y `CHIME_MEDIA_REGION` en `backend/.env`; `CHIME_CONTROL_REGION` queda por defecto en `us-east-1`. La API crea la reunión y entrega un asistente autorizado solo al paciente o médico de esa cita. El frontend conecta audio y video con el SDK web de Chime. Al finalizar, la API elimina la reunión.

En ECS, asigna al **task role** de la API permisos mínimos `chime:CreateMeeting`, `chime:CreateAttendee` y `chime:DeleteMeeting`. No pongas claves AWS estáticas en `.env` ni en React. Chime debe habilitarse después de que tu despliegue tenga la cuenta, región e IAM configurados; no puede probarse contra AWS desde el modo local sin esos recursos.

## Correspondencia con el diagrama AWS

| Componente del diagrama | Estado de la aplicación |
| --- | --- |
| Frontend React | Preparado para compilar a `frontend/dist` y alojarlo en S3/CloudFront. |
| API Express y citas/triaje | Contenedor listo para ECS Fargate; valida roles y accede a PostgreSQL por `DATABASE_URL`. |
| Historial de atención | El médico registra notas asociadas a una cita completada y decide cuándo compartirlas con el paciente. No sustituye una HCE/HIS longitudinal ni sincroniza datos externos. |
| PostgreSQL | Funciona localmente con Docker; `DATABASE_SSL` permite preparar conexión TLS a RDS. Multi-AZ se configura en AWS. |
| Amazon Chime SDK | Integración disponible con `VIDEO_PROVIDER=chime`; requiere región e IAM role del servicio. |
| MFA | MFA TOTP funcional por cuenta en el login propio; Cognito MFA aún no integrado. |
| HIS/HCE, PACS y VPN de clínicas | Aún no conectados. Requieren endpoint, mecanismo de autenticación y formato de integración que proporcione la clínica. |
| Documentos y DICOM | Funcionan en Docker con volumen local persistente; en AWS requieren S3 privado, CORS e IAM. La conexión al PACS permanece pendiente. |
| Notificaciones y auditoría | Bandeja persistente por usuario y auditoría accesible solo para administración. |
| Operaciones | La app comprueba API/PostgreSQL y muestra configuración de integraciones. CloudWatch/GuardDuty/CloudTrail y alertas AWS se configuran aparte. |
| Respaldos y recuperación | No ejecutados por la app. Configura AWS Backup para RDS/S3, políticas de retención, alarmas y pruebas de restauración en la cuenta AWS. |
| Route 53, CloudFront, WAF, ALB, VPC, VPN, RDS Multi-AZ, KMS, Backup, CloudWatch, CloudTrail y GuardDuty | Son recursos de infraestructura AWS: se configuran durante tu despliegue; no son pantallas de React ni se crean al iniciar Docker. |

La imagen es la arquitectura objetivo. Tener un contenedor compatible no significa que ya esté desplegado o integrado con los recursos AWS del diagrama.

## Variables y seguridad

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | Conexión PostgreSQL. En Compose se usa la red interna y la URL del servicio `db`. |
| `JWT_SECRET` | Firma de sesiones. Debe ser aleatorio y privado. |
| `FRONTEND_ORIGIN` | Origen autorizado para CORS. En Compose es `http://localhost:5173`. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Cuenta inicial; no cambian la contraseña de una cuenta que ya existe. |
| `TURN_URL`, `TURN_SHARED_SECRET` | Opcionales para retransmisión de WebRTC con credenciales temporales. |
| `DATABASE_SSL` | Activa TLS hacia una base remota como RDS. |
| `MFA_ENCRYPTION_KEY` | Clave aleatoria de 32 bytes (64 caracteres hex) para cifrar secretos TOTP; obligatoria para activar MFA. |
| MEDICAL_DOCUMENTS_STORAGE | Usa local para Docker de desarrollo o s3 para AWS. |
| AWS_REGION, MEDICAL_DOCUMENTS_BUCKET | Región y bucket privado para almacenamiento en S3. En AWS usa el task role de ECS. |
| `MEDICAL_DOCUMENTS_KMS_KEY_ID` | Opcional; especifica la clave KMS propia para los documentos. |

Por solicitud académica, backend/.env se incluye en el repositorio con valores locales/de demostración. No reutilices esos valores ni los uses en AWS. En AWS almacena los secretos de producción en Secrets Manager; usa HTTPS, base privada, backups, controles de red y monitoreo.

## Verificación

- `npm run build`: debe compilar React sin errores.
- `GET http://localhost:4000/api/health`: debe devolver `database: connected`.
- Prueba con dos cuentas y dos navegadores todos los pasos del flujo anterior, incluida la conexión real de audio/video y el cierre.
- Repite la prueba con dispositivos en redes diferentes después de configurar TURN.

El triaje es orientativo, no diagnostica ni reemplaza una evaluación clínica. El historial de atención permite notas por cita, pero no sustituye una HCE/HIS longitudinal ni se integra con ella. Tampoco se implementan recetas integradas, interoperabilidad HIS/HCE, conexión PACS/VPN ni AWS Backup; Cognito no está integrado. Los documentos y DICOM se guardan localmente en Docker o en S3 al configurar AWS. Antes de uso asistencial real se requieren revisión clínica, privacidad, seguridad, normativa y validación del despliegue.
