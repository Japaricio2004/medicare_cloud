# Guía AWS de MediCare Cloud

## Para qué sirve este README

Aquí están los pasos, en orden, para llevar el proyecto local a una demostración accesible en AWS siguiendo el diagrama: React en S3 y CloudFront, API en ECS Fargate detrás de un ALB, PostgreSQL en RDS y documentos clínicos en un bucket S3 privado.

Este README prepara el despliegue, pero no crea recursos en tu cuenta. Las cuentas, la región, los nombres de recursos, los secretos y los costos dependen de tu AWS.

## Estado actual del proyecto

- El frontend se compila con Vite y usa rutas relativas /api.
- El backend tiene imagen Docker, API Express y endpoint de salud GET /api/health.
- El backend admite PostgreSQL remoto con TLS, almacenamiento S3 con URL prefirmada y videoconsulta Amazon Chime mediante configuración.
- La guía y plantilla de variables AWS están en este proyecto.
- docker-compose.yml es para desarrollo local; no lo uses como configuración de producción en AWS.
- No hay infraestructura AWS creada por este repositorio. El archivo backend/.env está versionado solo para esta entrega académica y contiene valores locales/de demostración; no pegues allí secretos reales de AWS o producción.

## Prioridades: qué hacer primero y qué puede esperar

### Prioridad 1 — Obligatorio para publicar una demo funcional

Completa estos pasos antes de compartir una URL:

- Define la región AWS y crea un presupuesto/alerta de gasto.
- Prepara red y grupos de seguridad sin exponer RDS ni la API directamente.
- Crea RDS PostgreSQL y guarda la conexión en Secrets Manager.
- Crea ECR y publica la imagen de la API.
- Crea los roles IAM de ejecución y de aplicación.
- Crea el bucket privado para documentos y configura cifrado, permisos y CORS.
- Crea el servicio ECS Fargate para la API y el ALB.
- Ejecuta inicialización de base y crea una cuenta administradora propia; no cargues cuentas demo.
- Publica el frontend en S3 y configura CloudFront para enviar /api/* al ALB.
- Comprueba el acceso HTTPS, login por rol, citas, triaje, documentos y logs.

**Si no puedes completar todos los módulos AWS del diagrama, prioriza lo anterior para tener una demo académica en línea.** Para una demo de bajo costo puedes empezar con una sola tarea API y RDS Single-AZ. Mantén RDS privada, S3 de documentos privado, contraseñas fuera del código, HTTPS y datos exclusivamente ficticios.

### Prioridad 2 — Recomendado antes de uso real o con datos personales

- AWS WAF delante de CloudFront y reglas para reducir tráfico malicioso.
- RDS Multi-AZ, más de una tarea ECS y escalado para tolerancia a fallos.
- AWS Backup con política de retención y restauración ensayada.
- Alarmas y métricas de CloudWatch; CloudTrail y GuardDuty.
- Dominio propio. Para una demo puede usarse el dominio HTTPS que CloudFront asigna por defecto.
- Cuarentena y análisis antivirus de archivos antes de permitir descargas.
- Revisión de seguridad, privacidad, continuidad y cumplimiento aplicable.

Estas piezas pueden posponerse para una demostración académica con datos ficticios, pero no para una puesta en servicio clínica.

### Prioridad 3 — Integraciones externas que no se resuelven solo en la consola AWS

- **HIS/HCE:** la clínica debe entregar endpoint, estándar/formato, autenticación y ambiente de pruebas; luego hay que implementar y validar el conector.
- **PACS/DICOMweb y VPN:** hacen falta endpoint PACS, credenciales, reglas de red y acuerdo con la clínica; el módulo actual almacena archivos DICOM, pero no consulta un PACS.
- **Amazon Cognito:** el inicio de sesión de la app usa autenticación propia con MFA TOTP; Cognito no está integrado. Activarlo requiere cambiar y probar el flujo de identidad en el código, además de configurar Cognito.
- **Respaldos:** la aplicación no crea backups. La política AWS Backup se crea en AWS y se debe comprobar recuperando una copia.
- **Chime:** la integración está en el código, pero necesita cuenta/región habilitada, rol IAM y pruebas reales. Si no se configura, no presentes la videoconsulta como probada en AWS.

No marques estas integraciones como completadas solo porque exista una pantalla o una variable de entorno.

## Paso 0 — Antes de crear recursos

1. Inicia sesión en la cuenta AWS correcta y comprueba la cuenta activa antes de usar CLI.
2. Elige una región compatible con los servicios que usarás; anota la región porque debe coincidir para ECS, ECR, RDS, S3, Secrets Manager y KMS. CloudFront es global.
3. En Billing crea un AWS Budget y alertas de gasto antes de desplegar. NAT Gateway, RDS Multi-AZ, tareas Fargate, ALB, WAF, logs y tráfico pueden generar cargos.
4. Decide si esta instalación será una demo académica con datos ficticios. No uses historias, DNI ni imágenes clínicas reales en una demo sin revisión y autorización.

## Paso 1 — Red privada y grupos de seguridad

Crea o selecciona una VPC en dos zonas de disponibilidad. Para la arquitectura objetivo:

- Subredes públicas: Application Load Balancer.
- Subredes privadas de aplicación: tareas ECS Fargate.
- Subredes privadas de datos: RDS PostgreSQL.
- No asignes dirección pública a RDS.
- La API debe recibir tráfico del ALB; RDS debe aceptar PostgreSQL solo desde el grupo de seguridad de la API.

Reglas de entrada recomendadas:

| Recurso | Puerto | Origen permitido |
| --- | ---: | --- |
| ALB público | 443 | Usuarios/CloudFront según la política que elijas |
| Tareas API | 4000 | Grupo de seguridad del ALB |
| RDS PostgreSQL | 5432 | Grupo de seguridad de las tareas API |

No abras 4000 ni 5432 a 0.0.0.0/0. Las tareas privadas necesitan una ruta para descargar imágenes y leer secretos: NAT Gateway o los endpoints VPC necesarios. Compara su costo antes de elegir; AWS documenta ambas opciones de conectividad privada.

## Paso 2 — Base de datos RDS PostgreSQL

1. En RDS crea una base PostgreSQL 16. Usa un nombre de base como medicare_cloud.
2. Elige VPC y subredes privadas; desactiva acceso público.
3. Para demo, RDS Single-AZ reduce complejidad y costo. Para alta disponibilidad usa Multi-AZ.
4. Define usuario y contraseña únicos. No reutilices medicare_dev_password ni la cuenta administradora local.
5. Activa cifrado, backups automáticos y TLS. Permite puerto 5432 solamente desde el grupo de seguridad de la API.
6. Al crear RDS, AWS te mostrará un endpoint y un puerto en RDS > Databases > tu base > Connectivity & security. El endpoint no es una dirección web para pacientes.
7. Construye DATABASE_URL con usuario, contraseña, endpoint, puerto y nombre de base, por ejemplo:

    postgresql://USUARIO:CONTRASEÑA@ENDPOINT_RDS:5432/medicare_cloud

8. Guarda esa URI como secreto DATABASE_URL en Secrets Manager. Si la contraseña contiene caracteres reservados de una URI, codifícalos antes de construir la cadena.

La plantilla local usa localhost solo para desarrollo. Docker Compose usa el host interno db. En ECS, localhost apuntaría al contenedor API y sería incorrecto.

## Paso 3 — Buckets S3 separados

Crea dos buckets distintos:

### Bucket web

- Se usa para frontend/dist.
- Activa bloqueo de acceso público.
- CloudFront será el único origen de lectura mediante Origin Access Control (OAC).
- No guardes aquí documentos médicos.

### Bucket de documentos

- Activa bloqueo de acceso público, cifrado KMS, versionado y política de ciclo de vida/retención según tu necesidad.
- No permitas acceso público ni descargas anónimas.
- Configura CORS para el origen HTTPS de la app y solicitudes PUT con los encabezados que firma la API: Content-Type, x-amz-server-side-encryption y x-amz-server-side-encryption-aws-kms-key-id.
- Permite GET en CORS solo si la descarga directa desde navegador lo requiere. No uses origen *.
- Restringe permisos IAM del backend al prefijo medical/* y a la clave KMS correspondiente.

La carga utiliza URL prefirmada: el navegador solicita autorización a la API y luego envía el archivo a S3. AWS explica que CORS debe permitir el método PUT y los encabezados solicitados por el navegador.

## Paso 4 — ECR: publicar la imagen del backend

Necesitas Docker Desktop y AWS CLI instalados y configurados. Primero confirma que la CLI apunta a tu cuenta:

    aws sts get-caller-identity

Desde PowerShell, reemplaza la región si elegiste otra:

    $awsRegion = "us-east-1"
    $accountId = (aws sts get-caller-identity --query Account --output text).Trim()
    $repository = "medicare-cloud-api"
    $imageTag = "1.0.0"
    $registry = "{0}.dkr.ecr.{1}.amazonaws.com" -f $accountId, $awsRegion

Crea un repositorio ECR desde la consola o con AWS CLI. Si ya existe, no lo vuelvas a crear. Después:

    aws ecr create-repository --repository-name $repository --region $awsRegion
    aws ecr get-login-password --region $awsRegion | docker login --username AWS --password-stdin $registry
    docker build -t medicare-cloud-api:1.0.0 -f backend/Dockerfile backend
    docker tag medicare-cloud-api:1.0.0 ("{0}/{1}:{2}" -f $registry, $repository, $imageTag)
    docker push ("{0}/{1}:{2}" -f $registry, $repository, $imageTag)

Usa ese URI completo de ECR como imagen del contenedor API en ECS. No subas node_modules. El .dockerignore excluye backend/.env de la imagen. El Dockerfile incluye el bundle CA público oficial de RDS en /app/certs/global-bundle.pem para validar TLS.

## Paso 5 — Secretos y roles IAM

Guarda en Secrets Manager:

- DATABASE_URL: URI privada de RDS.
- JWT_SECRET: valor aleatorio nuevo para firmar sesiones.
- MFA_ENCRYPTION_KEY: 64 caracteres hexadecimales aleatorios.
- ADMIN_PASSWORD: solo temporalmente para crear la cuenta inicial. Retírala de la definición normal después.

No pongas secretos de AWS o producción en la imagen, frontend, GitHub ni variables visibles del navegador. El backend/.env versionado es únicamente local/de demostración y no debe reutilizarse en AWS.

En ECS configura dos roles:

- **Task execution role:** ECS lo usa para descargar desde ECR, escribir logs y leer Secrets Manager. Necesita permisos para los secretos y, si corresponde, su clave KMS.
- **Task role:** el backend lo usa para S3/KMS y Chime. Limita S3 a medical/*; HeadObject requiere s3:GetObject. Para Chime, permite únicamente las acciones que usa la API: CreateMeeting, CreateAttendee y DeleteMeeting.

No uses Access Key/Secret Key permanentes dentro de la aplicación. AWS recomienda un task role para dar credenciales temporales al código que corre dentro de ECS.

## Paso 6 — ECS Fargate y ALB para la API

1. Crea un cluster ECS.
2. Crea una task definition Linux/Fargate con modo de red awsvpc y la imagen de ECR.
3. Expón el puerto de contenedor 4000. Configura logs en CloudWatch.
4. Define variables normales en la task definition: NODE_ENV=production, PORT=4000, FRONTEND_ORIGIN=https://TU-DOMINIO, DATABASE_SSL=true, DATABASE_SSL_REJECT_UNAUTHORIZED=true, DATABASE_SSL_CA_FILE=/app/certs/global-bundle.pem, VIDEO_PROVIDER=chime, CHIME_CONTROL_REGION, CHIME_MEDIA_REGION, AWS_REGION, MEDICAL_DOCUMENTS_STORAGE=s3, MEDICAL_DOCUMENTS_BUCKET y SEED_SAMPLE_ACCOUNTS=false.
5. Define DATABASE_URL, JWT_SECRET y MFA_ENCRYPTION_KEY como referencias a Secrets Manager; no como texto plano.
6. Configura health check GET /api/health.
7. Crea un Application Load Balancer con HTTPS y target group hacia el puerto 4000. El ALB debe enrutar a las tareas; no publiques el puerto 4000 directamente.
8. Crea el servicio ECS con una tarea para la demo. Para alta disponibilidad, usa tareas en varias zonas.
9. Verifica que el target group esté Healthy y que GET /api/health responda con database connected.

Para conectar tareas de subredes privadas a ECR, Secrets Manager y CloudWatch, prepara NAT Gateway o los VPC endpoints necesarios. Una tarea privada sin salida o endpoints suficientes puede fallar al iniciar.

## Paso 7 — Inicializar RDS y crear el administrador

Antes de abrir el sitio:

1. Usa una tarea ECS puntual con la misma imagen, red, seguridad y secretos de la API para ejecutar npm run db:init.
2. Para crear al administrador inicial, ejecuta npm run admin:bootstrap en una tarea puntual con ADMIN_NAME, ADMIN_EMAIL y ADMIN_PASSWORD cargados temporalmente desde Secrets Manager.
3. Retira ADMIN_PASSWORD de la configuración normal de ECS.
4. Mantén SEED_SAMPLE_ACCOUNTS=false; no ejecutes la siembra de cuentas demo en la base AWS.
5. Guarda el acceso inicial en un gestor seguro. Cambia la contraseña de demostración antes de compartir el sitio.

No ejecutes migraciones o inicialización destructiva sobre una base con información real sin respaldo y revisión previa.

## Paso 8 — CloudFront: frontend y ruta de API

1. Construye el frontend desde la raíz del proyecto:

    npm ci
    npm run build

2. Sube frontend/dist al bucket web privado:

    $webBucket = "NOMBRE-DEL-BUCKET-WEB"
    aws s3 sync .\frontend\dist ("s3://{0}" -f $webBucket)

3. Crea la distribución CloudFront con dos orígenes: bucket web mediante OAC y ALB HTTPS.
4. Deja el bucket web como origen predeterminado y el ALB como origen del patrón /api/*.
5. En /api/* usa política de caché desactivada. Reenvía Authorization, Origin, Content-Type, parámetros necesarios y métodos de la API, incluidos OPTIONS.
6. Configura rutas SPA para que rutas como /citas o /seguridad respondan con frontend/dist/index.html.
7. Usa el hostname HTTPS que proporciona CloudFront para la primera demo. Si tienes dominio propio, agrega Alternate domain name, certificado ACM compatible con CloudFront en us-east-1 y registro DNS.
8. Define FRONTEND_ORIGIN con el origen exacto que verá el navegador. Luego crea una nueva revisión/despliegue de la task definition.
9. Después de una actualización del frontend, invalida /index.html en CloudFront si el navegador conserva una versión anterior.

CloudFront permite enviar solicitudes API a un Application Load Balancer como origen dinámico. Mantén la caché de la API desactivada para no reutilizar respuestas con datos de otra sesión.

## Paso 9 — Videoconsultas

Para usar Amazon Chime:

- Establece VIDEO_PROVIDER=chime y CHIME_MEDIA_REGION compatible.
- Da al task role de la API permisos mínimos para CreateMeeting, CreateAttendee y DeleteMeeting.
- Confirma que Chime está disponible para la cuenta/región y vuelve a desplegar la task definition.
- Prueba con paciente y médico en dispositivos y redes diferentes, dando permisos de cámara/micrófono.
- Si Chime no está configurado, no presentes la videoconsulta como verificada en AWS. La alternativa WebRTC también requiere conectividad TURN para redes restrictivas.

## Paso 10 — Monitoreo, copias y revisión

Antes de compartir la URL, confirma:

- ECS API estable y ALB saludable.
- CloudWatch recibe logs de API; crea alarmas para errores, CPU/memoria y tareas detenidas.
- RDS tiene cifrado, backups y ventana de retención definida.
- Realiza una restauración de prueba; decir “backup habilitado” no demuestra que se pueda recuperar.
- Bucket de documentos no es público y el task role solo puede acceder a los objetos autorizados.
- WAF, CloudTrail y GuardDuty están activados según el nivel de exposición.
- El frontend abre por HTTPS y /api/* llega a la API correcta.
- No hay usuarios, contraseñas, DNI ni archivos reales de prueba compartidos.

## Si no alcanza el presupuesto: qué posponer y qué no

**Se puede posponer para una demo académica con datos ficticios:** dominio propio, alta disponibilidad Multi-AZ, autoescalado, WAF avanzado, GuardDuty y automatización CI/CD. CloudFront ya entrega una URL HTTPS para la demo. RDS Single-AZ y una tarea Fargate reducen el alcance, pero son menos resilientes.

**No pospongas para una demo pública:** RDS privado, S3 de documentos privado, HTTPS, credenciales fuera del repositorio, permisos mínimos, SEED_SAMPLE_ACCOUNTS=false, ruta /api/* correcta y comprobación del health check.

**No uses la demo para atención clínica real** hasta tener, como mínimo, revisión de seguridad/privacidad, backups restaurables, análisis antivirus, monitoreo, cumplimiento aplicable y las integraciones clínicas realmente implementadas y validadas.

## Lista final para marcar

### Demo académica

- [ ] Cuenta y región AWS confirmadas; presupuesto y alertas configurados.
- [ ] VPC, subredes y grupos de seguridad revisados.
- [ ] RDS privado creado; endpoint y credenciales en Secrets Manager.
- [ ] Bucket S3 privado para documentos; cifrado, CORS e IAM comprobados.
- [ ] Imagen API publicada en ECR.
- [ ] ECS task definition, task role, execution role y servicio creados.
- [ ] ALB saludable; GET /api/health informa database connected.
- [ ] Esquema inicializado; administrador propio creado; datos seed desactivados.
- [ ] Frontend compilado y publicado en S3 privado.
- [ ] CloudFront sirve React y envía /api/* al ALB sin caché.
- [ ] HTTPS, login, roles, citas, triaje y documentos comprobados.
- [ ] Chime probado desde dos cuentas y dos redes, si forma parte de la presentación.

### Operación clínica real

- [ ] WAF, CloudTrail, GuardDuty y alertas configurados.
- [ ] RDS Multi-AZ, AWS Backup y restauración comprobada.
- [ ] Antivirus/cuarentena de documentos desplegado.
- [ ] Integraciones HIS/HCE y PACS/VPN desarrolladas y validadas con la clínica.
- [ ] Decisión de identidad: MFA propio o migración a Cognito implementada y probada.
- [ ] Revisión clínica, seguridad, privacidad y cumplimiento aprobados.

## Documentación oficial de AWS

- [Crear una tarea y servicio ECS Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/getting-started-fargate.html)
- [Construir y subir imágenes a ECR para ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/create-container-image.html)
- [Rol IAM de tareas ECS para permisos de la aplicación](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-iam-roles.html)
- [Rol de ejecución ECS y lectura de secretos](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_execution_IAM_role.html)
- [Obtener endpoint de RDS PostgreSQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_GettingStarted.CreatingConnecting.PostgreSQL.html)
- [Certificados TLS de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html)
- [Red de tareas Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)
- [Conectividad saliente de ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/networking-outbound.html)
- [CloudFront con orígenes dinámicos y caché](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html)
- [CORS de S3 para solicitudes PUT](https://docs.aws.amazon.com/AmazonS3/latest/userguide/cors-troubleshooting.html)
- [Acceso privado OAC a un bucket S3 desde CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html)