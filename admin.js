const byId = (id) => document.getElementById(id);
const login = byId("login");
const search = byId("search");
const scanForm = byId("scanForm");
const workMenu = byId("workMenu");
const showMenu = byId("showMenu");
const workOptions = [...workMenu.querySelectorAll("[data-mode]")];
const scanTitles = {
  entry: "Registrar entrada",
  exit: "Registrar salida",
  record: "Abrir hoja de registración con QR"
};
let workMode = "";
const scanCode = byId("scanCode");
const scanSubmit = byId("scanSubmit");
const scanResult = byId("scanResult");
const scanAlert = byId("scanAlert");
const badgePattern = /^RAV-VBS-2027:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;
let scannerAudio;
let scanPending = false;
const status = byId("status");
const config = window.RAV_VBS;
const signaturePattern = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/;
const dateTime = new Intl.DateTimeFormat("es-US", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Chicago"
});
let token;
let expiration;
let inactivityTimer;
let lastActivity=0;
const VBS_ADMIN_IDLE=10*60*1000;
let page = 0;
let requestNumber = 0;
let deletionInProgress = null;
const deleteButton = byId("deleteRegistration");
const deleteStatus = byId("deleteStatus");

// Approved VBS 2027 class names; leave the existing Supabase config.js untouched.
function vbsClassLabel(age) {
  if (age >= 4 && age <= 5) return "BENJAMIN";
  if (age >= 6 && age <= 7) return "JOSEPH";
  if (age >= 8 && age <= 9) return "LEVI";
  if (age >= 10 && age <= 14) return "JUDAH";
  return "Grupo por asignar";
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

async function call(path, body) {
  const endpoint = new URL(path, config.supabaseUrl);
  if (endpoint.protocol !== "https:") throw new Error("HTTPS required");
  const headers = { apikey: config.publishableKey, "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    let detail;
    try { detail=await response.json(); }catch{}
    throw Object.assign(new Error("Request failed"),{status:response.status,
      scanFailure: ["VBS_ENTRY_REQUIRED","VBS_ATTENDANCE_INCONSISTENT"].includes(detail?.message)?detail.message:null});
  }
  return response.status === 204 ? null : response.json();
}

function closeDetail() {
  deleteButton.onclick = null;
  deleteButton.disabled = true;
  deleteStatus.textContent = "";
  byId("printSingleBadge").onclick = null;
  byId("detail").hidden = true;
  byId("record").replaceChildren();
}

function resetSession(message = "") {
  token = null;
  deletionInProgress = null;
  window.vbsBatch?.reset();
  requestNumber++;
  clearTimeout(expiration);
  clearTimeout(inactivityTimer);
  lastActivity=0;
  login.reset();
  search.reset();
  scanForm.reset();
  setWorkMode("");
  login.hidden = false;
  byId("panel").hidden = true;
  byId("results").replaceChildren();
  closeDetail();
  status.textContent = message;
}

function showFailure(error) {
  if (error.status === 401 || error.status === 403) {
    resetSession("La sesión venció o esta cuenta no tiene acceso al panel.");
  } else {
    status.textContent = "No se pudo cargar el registro. Intenta de nuevo.";
  }
}

async function listPage(index) {
  window.vbsBatch?.close();
  const request = ++requestNumber;
  const results = byId("results");
  const query = search.elements.name.value.trim();
  status.textContent = "Buscando…";
  try {
    const entries = await call("/rest/v1/rpc/vbs_admin_list", { query_text: query, page_index: index });
    if (request !== requestNumber) return false;
    page = index;
    closeDetail();
    const list = element("ul");
    for (const entry of entries.slice(0, 25)) {
      const item = element("li");
      const button = element("button");
      button.type = "button";
      button.append(element("strong", entry.child_name || "Registro sin nombre"),
        element("span", [entry.age ? entry.age + " años" : "", formatTime(entry.submitted_at)].filter(Boolean).join(" · ")));
      button.addEventListener("click", () => openRecord(entry.id));
      item.append(button);
      window.vbsBatch?.decorateRow(item, entry);
      list.append(item);
    }
    results.replaceChildren(entries.length ? list : element("p", "No se encontraron inscripciones."));
    window.vbsBatch?.syncPage(entries.slice(0, 25));
    byId("prev").disabled = page === 0;
    byId("next").disabled = entries.length < 26;
    byId("page").textContent = "Página " + (page + 1);
    status.textContent = "";
    return true;
  } catch (error) {
    if (request === requestNumber) showFailure(error);
    return false;
  }
}

login.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = login.querySelector("button");
  button.disabled = true;
  try {
    if (!config?.supabaseUrl || !config.publishableKey) {
      status.textContent = "Falta la configuración de Supabase en config.js.";
      return;
    }
    status.textContent = "Verificando acceso…";
    const session = await call("/auth/v1/token?grant_type=password", {
      email: login.elements.email.value.trim(),
      password: login.elements.password.value
    });
    token = session.access_token;
    vbsAdminActivity();
    expiration = setTimeout(() => resetSession("Vuelve a iniciar sesión."), Math.max(0, session.expires_in - 10) * 1000);
    if (await listPage(0)) {
      login.hidden = true;
      byId("panel").hidden = false;
      workOptions[0].focus();
    } else if (token) {
      resetSession("No se pudo abrir el panel. Intenta de nuevo.");
    }
  } catch {
    resetSession("No se pudo iniciar sesión. Revisa el correo y la contraseña.");
  } finally {
    login.elements.password.value = "";
    button.disabled = false;
  }
});

search.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!deletionInProgress) listPage(0);
});
byId("prev").addEventListener("click", () => { if (!deletionInProgress) listPage(Math.max(0, page - 1)); });
byId("next").addEventListener("click", () => { if (!deletionInProgress) listPage(page + 1); });

function endVbsSession(message){
  const revoke=token?call("/auth/v1/logout?scope=local",{}):Promise.resolve();
  resetSession(message);
  revoke.catch(()=>{});
}
function vbsAdminActivity(){
  if(!token)return;
  if(lastActivity && Date.now()-lastActivity>=VBS_ADMIN_IDLE){
    endVbsSession("Sesión cerrada por inactividad. Vuelve a iniciar sesión.");return;
  }
  lastActivity=Date.now();
  clearTimeout(inactivityTimer);
  inactivityTimer=setTimeout(()=>endVbsSession("Sesión cerrada por inactividad. Vuelve a iniciar sesión."),VBS_ADMIN_IDLE);
}
for(const type of ["pointerdown","keydown","touchstart"])document.addEventListener(type,vbsAdminActivity,{passive:true});
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden && token && Date.now()-lastActivity>=VBS_ADMIN_IDLE)
    endVbsSession("Sesión cerrada por inactividad. Vuelve a iniciar sesión.");
});
byId("logout").addEventListener("click",()=>endVbsSession("Sesión cerrada."));
window.addEventListener("pagehide", () => resetSession());
byId("closeDetail").addEventListener("click", () => {
  if (deletionInProgress) return;
  closeDetail();
  if (scanTitles[workMode]) scanCode.focus();
});
byId("print").addEventListener("click", () => window.print());

function formatTime(value) {
  const date = new Date(value);
  return value && !Number.isNaN(date.valueOf()) ? dateTime.format(date) : "";
}

function display(value) {
  return ({ yes: "Sí", no: "No", male: "Masculino", female: "Femenino" })[value] ?? (value || "—");
}

function addSection(record, title, rows, paragraphs = [], imageValue) {
  const section = element("section");
  section.append(element("h3", title));
  for (const paragraph of paragraphs) section.append(element("p", paragraph));
  const fields = element("dl");
  for (const [label, value] of rows) {
    const field = element("div");
    field.append(element("dt", label), element("dd", display(value)));
    fields.append(field);
  }
  section.append(fields);
  if (imageValue === null) {
    section.append(element("p", "Este registro conserva el nombre escrito del firmante."));
  } else if (imageValue) {
    const image = element("img");
    image.className = "signature";
    image.alt = "Firma manuscrita";
    image.src = imageValue;
    section.append(image);
  }
  record.append(section);
}

function signatureImage(value) {
  return typeof value === "string" && value.length <= 50000 && signaturePattern.test(value) ? value : null;
}

function showRecord(entry) {
  const r = entry.registration_data;
  byId("printSingleBadge").onclick = () => window.vbsBatch?.openSingle(entry);
  deleteStatus.textContent = "";
  deleteButton.disabled = Boolean(deletionInProgress);
  byId("print").disabled = Boolean(deletionInProgress);
  byId("printSingleBadge").disabled = Boolean(deletionInProgress);
  deleteButton.onclick = () => deleteRegistration(entry);
  const record = byId("record");
  record.replaceChildren(element("h2", r.childName || "Registro de VBS 2027"),
    element("p", [formatTime(entry.submitted_at), entry.id].join(" · ")));
  const version = r.waiverVersion === "rav-vbs-2027-v1";
  addSection(record, "Registro del niño", [
    ["Nombre completo", r.childName], ["Fecha de nacimiento", r.birthDate], ["Edad", r.age],
    ["Sexo", r.gender], ["Dirección", r.address], ["Talla de camisa", r.shirt]
  ]);
  const childSection = record.lastElementChild;
  const photo = r.badgePhoto;
  if (typeof photo === "string" && photo.length <= 180000 && signaturePattern.test(photo)) {
    const image = element("img");
    image.className = "child-photo";
    image.alt = "Fotografía de identificación del niño";
    image.src = photo;
    childSection.prepend(image);
  } else {
    childSection.append(element("p", "Sin fotografía de identificación."));
  }
  addSection(record, "Información médica", [
    ["¿Alergias?", r.allergies], ["Detalle de alergias", r.allergiesDetail],
    ["¿Toma medicamentos?", r.medications], ["Detalle de medicamentos", r.medicationsDetail],
    ["¿Condición médica?", r.medicalCondition], ["Detalle de condición médica", r.medicalConditionDetail]
  ]);
  addSection(record, "Padre, madre o tutor", [
    ["Nombre", r.guardianName], ["Relación con el niño", r.relationship], ["Teléfono principal", r.guardianPhone],
    ["Contacto de emergencia", r.emergencyName], ["Teléfono de emergencia", r.emergencyPhone]
  ]);
  addSection(record, "Autorización médica de emergencia", [
    ["Autoriza", r.medicalConsent], ["Nombre firmado", r.medicalSignature], ["Fecha", r.medicalDate]
  ], version ? [
    "En caso de emergencia y si no se puede localizar a los padres o tutores, autorizo al personal responsable a obtener atención médica para mi hijo(a).",
    "In the event of an emergency and if parents or guardians cannot be reached, I authorize the responsible staff to obtain medical treatment for my child."
  ] : [], signatureImage(r.medicalSignatureImage));
  addSection(record, "Deslinde de responsabilidad / Liability waiver", [
    ["Versión", r.waiverVersion], ["Nombre firmado", r.waiverSignature]
  ], version ? [
    "Yo, " + (r.guardianName || "________________") + ", autorizo la participación del menor en las actividades de la iglesia.",
    "I authorize the child's participation in church activities.",
    "Libero de responsabilidad a la iglesia, pastores, líderes y/o voluntarios por accidentes o pérdidas.",
    "I release the church, pastors, leaders, and volunteers from liability except in cases of gross negligence."
  ] : ["El texto de esta versión no está disponible en el panel."], signatureImage(r.waiverSignatureImage));
  addSection(record, "Autorización de fotografía y video", [
    ["Autoriza", r.photoConsent], ["Padre o tutor", r.photoGuardian],
    ["Nombre firmado", r.photoSignature], ["Fecha", r.photoDate]
  ], r.photoReleaseVersion === "rav-vbs-2027-photo-release-v2" ? [
    "Autorizo a Ríos de Agua Viva (RAV VBS) a tomar y utilizar fotografías y videos de mi hijo(a) durante las actividades de VBS 2027 para fines ministeriales y promocionales de la iglesia, incluyendo su sitio web y redes sociales oficiales.",
    "I authorize Ríos de Agua Viva (RAV VBS) to take and use photographs and videos of my child during VBS 2027 activities for the church’s ministry and promotional purposes, including its official website and social media."
  ] : version && !r.photoReleaseVersion ? [
    "Autorizo a la iglesia a utilizar fotografías o videos de mi hijo(a) para fines ministeriales y promocionales.",
    "I authorize the church to use photographs or videos of my child for ministry and promotional purposes."
  ] : ["El texto de esta versión de autorización no está disponible en el panel."], signatureImage(r.photoSignatureImage));
  byId("detail").hidden = false;
  byId("detail").focus();
}

async function deleteRegistration(entry) {
  if (!token || deletionInProgress || !entry?.id) return;
  const name = entry.registration_data?.childName || "este niño";
  const confirmed = window.confirm(
    '¿Eliminar definitivamente la registración de "' + name + '"?\n\n' +
    'Se eliminarán sus datos, fotografía, firmas y registros de asistencia asociados en Supabase. ' +
    'El QR del gafete dejará de encontrar el registro. Las copias de Google Sheets y los PDF ya descargados no se eliminan automáticamente. Esta acción no se puede deshacer desde el panel.'
  );
  if (!confirmed) return;

  const operation = { session: token, id: entry.id };
  deletionInProgress = operation;
  deleteButton.disabled = true;
  byId("print").disabled = true;
  byId("printSingleBadge").disabled = true;
  deleteStatus.textContent = "Eliminando registración…";
  window.vbsBatch?.close();
  try {
    const result = await call("/rest/v1/rpc/vbs_admin_delete", { record_id: entry.id });
    if (deletionInProgress !== operation || token !== operation.session) return;
    if (result === "checked_in") {
      deleteStatus.textContent = "No puedes eliminar esta registración: el niño todavía tiene una entrada activa de hoy. Registra su salida primero.";
      return;
    }
    if (result !== "deleted" && result !== "not_found") {
      throw new Error("Unexpected delete response");
    }
    window.vbsBatch?.discard(entry.id);
    closeDetail();
    clearScanMessage();
    const message = result === "deleted"
      ? "Registración eliminada. Su gafete ya no encontrará el registro."
      : "Esta registración ya no existe.";
    if (workMode === "search") {
      const index = page;
      const loaded = await listPage(index);
      if (deletionInProgress !== operation || token !== operation.session) return;
      if (loaded && page > 0 && !byId("results").querySelector("li")) {
        await listPage(page - 1);
      }
      if (token === operation.session) {
        status.textContent = message;
        search.elements.name.focus();
      }
    } else if (workMode === "record") {
      scanResult.textContent = message;
      scanCode.focus();
    } else {
      status.textContent = message;
    }
  } catch (error) {
    if (deletionInProgress !== operation || token !== operation.session) return;
    if (error.status === 401 || error.status === 403) showFailure(error);
    else {
      const message = error.status === 404
        ? "La función para eliminar aún no está instalada en Supabase. Ejecuta vbs-eliminar-registros.sql."
        : "No se pudo confirmar la eliminación. Actualiza la lista para comprobar si el registro sigue existiendo antes de intentarlo otra vez.";
      if (byId("detail").hidden) status.textContent = message;
      else deleteStatus.textContent = message;
    }
  } finally {
    if (deletionInProgress === operation) {
      deletionInProgress = null;
      deleteButton.disabled = byId("detail").hidden;
      byId("print").disabled = false;
      byId("printSingleBadge").disabled = false;
    }
  }
}

async function openRecord(id) {
  if (deletionInProgress) return;
  window.vbsBatch?.close();
  const request = ++requestNumber;
  closeDetail();
  status.textContent = "Abriendo formulario…";
  try {
    const entries = await call("/rest/v1/rpc/vbs_admin_detail", { record_id: id });
    if (request !== requestNumber) return;
    if (!entries.length) {
      status.textContent = "No se encontró el formulario.";
      return;
    }
    showRecord(entries[0]);
    status.textContent = "";
  } catch (error) {
    if (request === requestNumber) showFailure(error);
  }
}

function setWorkMode(mode) {
  window.vbsBatch?.close();
  requestNumber++;
  status.textContent = "";
  workMode = mode;
  workMenu.hidden = Boolean(mode);
  showMenu.hidden = !mode;
  byId("recordsView").hidden = mode !== "search";
  scanForm.closest(".scanner").hidden = !scanTitles[mode];
  closeDetail();
  clearScanMessage();
  scanCode.value = "";
}

showMenu.addEventListener("click", () => {
  if (deletionInProgress) return;
  setWorkMode("");
  workOptions[0].focus();
});

for (const option of workOptions) {
  option.addEventListener("click", () => {
    if (deletionInProgress) return;
    const mode = option.dataset.mode;
    setWorkMode(mode);
    if (mode === "search") {
      listPage(0);
      search.elements.name.focus();
      return;
    }
    byId("scannerTitle").textContent = scanTitles[mode];
    enableScannerAudio();
    scanCode.focus();
  });
}

function clearScanMessage() {
  scanResult.textContent = "";
  scanAlert.textContent = "";
  scanAlert.hidden = true;
}

function medicalSound() {
  if (scannerAudio?.state !== "running") return;
  const start = scannerAudio.currentTime;
  for (const offset of [0, 0.24]) {
    const tone = scannerAudio.createOscillator();
    const volume = scannerAudio.createGain();
    const time = start + offset;
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.18, time);
    volume.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
    tone.connect(volume).connect(scannerAudio.destination);
    tone.start(time);
    tone.stop(time + 0.16);
  }
}

function enableScannerAudio() {
  // The browser can require a user gesture before playing scanner alerts.
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio) {
    try {
      scannerAudio ??= new Audio();
      scannerAudio.resume().catch(() => {});
    } catch {
      scannerAudio = undefined;
    }
  }
}

scanForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = token;
  const mode = workMode;
  if (!session || !scanTitles[mode] || scanPending || deletionInProgress) return;
  clearScanMessage();
  const match = badgePattern.exec(scanCode.value.trim());
  scanCode.value = "";
  if (!match) {
    scanResult.textContent = "El código no corresponde a un gafete de VBS 2027.";
    scanCode.focus();
    return;
  }

  const id = match[1];
  scanPending = true;
  showMenu.disabled = true;
  scanSubmit.disabled = true;
  scanResult.textContent = "Procesando gafete…";
  try {
    const [entry] = await call("/rest/v1/rpc/vbs_admin_scan", { record_id: id, scan_mode: mode });
    if (session !== token) return;
    if (!entry) {
      scanResult.textContent = "No se encontró una inscripción para este gafete.";
      return;
    }

    if (entry.medical_alert) {
      scanAlert.hidden = false;
      scanAlert.textContent = "Alerta médica. Revisa la información médica en la hoja de registración.";
      medicalSound();
    }

    const times = "Entrada: " + (formatTime(entry.entry_at) || "pendiente") +
      " · Salida: " + (formatTime(entry.exit_at) || "pendiente");
    if (mode === "record") {
      scanResult.textContent = times;
      await openRecord(id);
    } else {
      closeDetail();
      const action = mode === "entry" ? "Entrada" : "Salida";
      const confirmation = entry.recorded ? " registrada" : " ya registrada";
      scanResult.textContent = entry.child_name + " · " + action + confirmation + " · " + times;
    }
  } catch (error) {
    if (session !== token) return;
    if (error.status === 401 || error.status === 403) {
      showFailure(error);
    } else if(error.scanFailure==="VBS_ENTRY_REQUIRED"){
      scanResult.textContent="Salida no registrada: primero registra la entrada de hoy.";
    } else if(error.scanFailure==="VBS_ATTENDANCE_INCONSISTENT"){
      scanResult.textContent="Registro de asistencia inconsistente. Consulta al responsable antes de continuar.";
    } else {
      scanResult.textContent = "No se pudo procesar el gafete. Vuelve a escanearlo.";
    }
  } finally {
    scanPending = false;
    showMenu.disabled = false;
    scanSubmit.disabled = false;
    if (session === token && byId("detail").hidden) scanCode.focus();
  }
});
