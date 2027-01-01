const config = window.RAV_VBS;
const byId = (id) => document.getElementById(id);
const form = byId("registration");
const submit = byId("submit");
const status = byId("status");
const receipt = byId("receipt");
const preview = !config.supabaseUrl || !config.publishableKey;
const waiverVersion = "rav-vbs-2027-v1";
const signaturePads = new Map();
let pendingRegistration;
let registrationBusy=false;
let demoBadgeActive=false;

function field(parent, name, caption, { type = "text", options, required = true, ...attributes } = {}) {
  const label = document.createElement("label");
  label.append(vbsText(caption));
  const input = document.createElement(options ? "select" : "input");
  input.name = name;
  input.required = required;
  if (options) {
    const allOptions = [["", "Selecciona · Select"], ...options];
    for (const [value, text] of allOptions) {
      const option = new Option("", value);
      const [es, en = es] = vbsParts(text);
      option.textContent = es;
      option.dataset.en = en;
      input.add(option);
    }
  } else {
    input.type = type;
    if (type === "text") input.maxLength = 150;
  }
  for (const [key, value] of Object.entries(attributes)) input.setAttribute(key, value);
  label.append(input);
  parent.append(label);
  return { label, input };
}

function choice(parent, name, title, options = [["yes", "Sí / Yes"], ["no", "No"]]) {
  const group = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.append(vbsText(title));
  group.append(legend);
  for (const [value, caption] of options) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = name;
    input.value = value;
    input.required = true;
    label.append(input, " ", vbsText(caption));
    group.append(label);
  }
  parent.append(group);
  return group;
}

const child = byId("child");
field(child, "childName", "Nombre completo / Full name");
const { input: birthDate } = field(child, "birthDate", "Fecha de nacimiento / Date of birth", { type: "date" });
const { input: ageInput } = field(child, "age", "Edad / Age", { type: "number", min: 0, max: 17, readonly: "" });
field(child, "gender", "Sexo / Gender", { options: [["male", "Masculino / Male"], ["female", "Femenino / Female"]] });
field(child, "address", "Dirección, ciudad, estado y código postal / Address, city, state and ZIP", { maxlength: 300 });
field(child, "shirt", "Talla de camisa / T-shirt size", { options: ["XS", "S", "M", "L", "XL"].map((size) => [size, size]) });

const medical = [
  ["allergies", "¿Tiene alguna alergia? / Does your child have any allergies?"],
  ["medications", "¿Toma medicamentos actualmente? / Is your child currently taking any medications?"],
  ["medicalCondition", "¿Tiene alguna condición médica que debamos conocer? / Is there a medical condition we should know about?"]
];
for (const [name, caption] of medical) {
  const group = choice(byId("medical"), name, caption);
  const { label, input } = field(group, name + "Detail", "Especifique / Please specify", { required: false, maxlength: 500 });
  label.className = "detail";
  label.hidden = true;
  input.disabled = true;
  group.addEventListener("change", () => {
    const active = form.elements[name].value === "yes";
    label.hidden = !active;
    input.disabled = !active;
    input.required = active;
    if (!active) input.value = "";
  });
}

const guardian = byId("guardian");
const { input: guardianName } = field(guardian, "guardianName", "Nombre completo / Full name");
field(guardian, "relationship", "Relación con el niño / Relationship to child");
field(guardian, "guardianPhone", "Teléfono principal / Primary phone", { type: "tel", maxlength: 35 });
field(byId("emergency"), "emergencyName", "Nombre / Name");
field(byId("emergency"), "emergencyPhone", "Teléfono / Phone", { type: "tel", maxlength: 35 });

function localDate() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US",{
    timeZone:"America/Chicago", year:"numeric",month:"2-digit",day:"2-digit"
  }).formatToParts(new Date()).map(({type,value})=>[type,value]));
  return [parts.year,parts.month,parts.day].join("-");
}
function calculateVbsAge(dob,today){
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || dob>today)return null;
  const [y,m,d]=dob.split("-").map(Number),[ty,tm,td]=today.split("-").map(Number);
  const age=ty-y-((tm<m || (tm===m&&td<d))?1:0);
  return age>=0&&age<=17?age:null;
}
function updateVbsAge(){
  birthDate.max=localDate();
  const age=calculateVbsAge(birthDate.value,localDate());
  ageInput.value=age===null?"":String(age);
  birthDate.setCustomValidity(birthDate.value&&age===null
    ? (document.documentElement.lang==="en"?"Enter a valid date of birth (0–17 years).":"Ingresa una fecha de nacimiento válida (0–17 años)."):"");
  return age!==null;
}
birthDate.addEventListener("input",updateVbsAge);
birthDate.addEventListener("change",updateVbsAge);
birthDate.max=localDate();

function signature(parent, name, includeDate = true) {
  const grid = document.createElement("div");
  grid.className = "grid";
  parent.append(grid);
  field(grid, name + "Signature", "Nombre del firmante / Signer full name");
  signaturePads.set(name + "SignatureImage", window.createVbsSignaturePad(parent));
  if (includeDate) {
    const { input } = field(grid, name + "Date", "Fecha / Date", { type: "date" });
    input.defaultValue = localDate();
  }
}

choice(byId("medicalConsent"), "medicalConsent", "Autorización médica / Medical authorization");
signature(byId("medicalConsent"), "medical");
signature(byId("waiver"), "waiver", false);
choice(byId("photo"), "photoConsent", "Permiso de foto y video / Photo and video permission", [
  ["yes", "Sí autorizo / Yes, I authorize"], ["no", "No autorizo / No, I do not authorize"]
]);
field(byId("photo"), "photoGuardian", "Nombre del padre o tutor / Parent or guardian name");
signature(byId("photo"), "photo");
guardianName.addEventListener("input", () => {
  byId("waiverName").textContent = guardianName.value.trim() || "________________";
});

if (preview) {
  vbsMessage(byId("mode"), "Vista de prueba. Usa datos ficticios. Las inscripciones de prueba no se guardan. / Demo. Use sample data. Demo registrations are not saved.");
  byId("mode").hidden = false;
  delete submit.dataset.en;
  vbsMessage(submit, "Probar registro y gafete · Preview registration and badge");
}

function renderQR(value) {
  const qr = new window.RavQRCode(-1, 0);
  qr.addData(value);
  qr.make();
  const canvas = byId("code");
  const modules = qr.getModuleCount();
  const scale = 8;
  const margin = 4;
  canvas.width = canvas.height = (modules + 2 * margin) * scale;
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000";
  for (let row = 0; row < modules; row++) {
    for (let col = 0; col < modules; col++) {
      if (qr.isDark(row, col)) context.fillRect((col + margin) * scale, (row + margin) * scale, scale, scale);
    }
  }
}

function showBadge(id, data) {
  if(!preview)return;
  demoBadgeActive=true;
  byId("publicBadgePreview").hidden=false;
  byId("printBadge").hidden=false;
  byId("receiptPrivacy").hidden=true;
  const special = medical.some(([name]) => data[name] === "yes");
  const age = Number(data.age);
  const group = config.ageGroups.find(({ min, max }) => age >= min && age <= max);
  byId("badgeName").textContent = data.childName;
  const badgePhoto = byId("badgePhoto");
  const hasPhoto = Boolean(data.badgePhoto && window.vbsPhoto.isValid(data.badgePhoto));
  badgePhoto.hidden = !hasPhoto;
  badgePhoto.closest(".card").classList.toggle("has-photo", hasPhoto);
  if (hasPhoto) badgePhoto.src = data.badgePhoto;
  else badgePhoto.removeAttribute("src");
  vbsMessage(byId("badgeAge"), age + " años / " + age + " years old");
  const groupLabel = group?.label || "Grupo por asignar";
  const englishGroup = group ? group.label.replace(/^Grupo\s+/i, "Group ") : "Group to be assigned";
  vbsMessage(byId("badgeGroup"), [groupLabel, englishGroup]);
  vbsMessage(byId("badgeCare"), special ? "CUIDADO ESPECIAL / SPECIAL CARE" : "VBS 2027");
  byId("badgeCare").classList.toggle("special", special);
  byId("badgeId").textContent = (preview ? "DEMO-" : "VBS-") + id.slice(0, 8).toUpperCase();
  renderQR((preview ? "VBS-DEMO:" : "RAV-VBS-2027:") + id);
  vbsMessage(byId("receiptTitle"), preview ? "Gafete de prueba / Sample badge" : "Registro recibido / Registration received");
  form.hidden = true;
  receipt.hidden = false;
  const name = byId("badgeName");
  for (let size = 7; size >= 2.2; size -= .2) {
    name.style.fontSize = size + "cqw";
    const available = name.parentElement.clientHeight - byId("badgeAge").offsetHeight - byId("badgeGroup").offsetHeight;
    if (name.offsetHeight <= available * .87) break;
  }
  receipt.focus();
}

async function saveRegistration(id, data) {
  const endpoint = new URL("/rest/v1/rpc/register_vbs_2027", config.supabaseUrl);
  if (endpoint.protocol !== "https:") throw new Error("HTTPS required");
  const result = await fetch(endpoint, {
    method: "POST",
    headers: { apikey: config.publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify({ registration_id: id, registration_data: data }),
    cache: "no-store",
    signal: AbortSignal.timeout(15000)
  });
  if (!result.ok || await result.json() !== id) throw new Error("Registration failed");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (registrationBusy) return;
  if (window.vbsPhoto.busy()) {
    vbsMessage(status, "Espera a que termine de procesarse la fotografía. / Wait for the photo to finish processing.");
    return;
  }
  if (window.vbsPhoto.value() && !window.vbsPhoto.ready()) {
    vbsMessage(byId("photoStatus"),"Autoriza el uso privado de esta fotografía o elimínala para continuar. / Authorize private use of this photo or remove it to continue.");
    byId("badgePhotoConsent").focus();
    return;
  }
  if (!updateVbsAge() || !form.reportValidity()) {
    vbsMessage(status,"Verifica la fecha de nacimiento y los campos obligatorios. / Check the date of birth and required fields.");
    return;
  }
  const data = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
  const incomplete = Object.entries(data).find(([, value]) => value === "");
  if (incomplete) {
    vbsMessage(status, "Completa todos los campos obligatorios. / Complete all required fields.");
    form.elements[incomplete[0]].focus();
    return;
  }
  for (const [key, pad] of signaturePads) {
    if (!pad.hasSignature()) {
      pad.focus();
      return;
    }
    data[key] = pad.image();
  }
  const photo = window.vbsPhoto.value();
  if (photo) {
    data.badgePhoto = photo;
    data.badgePhotoConsent = "yes";
    data.badgePhotoConsentVersion = "rav-vbs-badge-photo-v1";
  }
  data.waiverVersion = waiverVersion;
  data.formLanguage = document.documentElement.lang;
  const serialized = JSON.stringify(data);
  try {
    if (!pendingRegistration || pendingRegistration.serialized !== serialized) {
      pendingRegistration = { id: crypto.randomUUID(), serialized };
    }
    const { id } = pendingRegistration;
    window.vbsPhoto.closeCamera();
    registrationBusy=true;
    submit.disabled = true;
    vbsMessage(status, "Procesando… / Processing…");
    if (!preview) await saveRegistration(id, data);
    vbsMessage(status, "");
    if(preview)showBadge(id,data);
    else showPrivateReceipt();
  } catch {
    vbsMessage(status, "No se pudo confirmar el registro. Intenta de nuevo. / The registration could not be confirmed. Try again.");
  } finally {
    registrationBusy=false;
    submit.disabled = false;
  }
});

byId("printBadge").addEventListener("click", () => {
  if(!preview||!demoBadgeActive)return;
  document.body.classList.add("print-badge");
  window.print();
});
window.addEventListener("afterprint", () => document.body.classList.remove("print-badge"));

function clearRegistrationData() {
  form.reset();
  for(const input of form.querySelectorAll("input,textarea")){
    if(input.type==="radio"||input.type==="checkbox") input.checked=false;
    else if(input.type!=="date")input.value="";
  }
  window.vbsPhoto.clear();
  byId("badgePhoto").removeAttribute("src");
  byId("badgePhoto").hidden=true;
  byId("badgePhoto").closest(".card").classList.remove("has-photo");
  for(const key of ["badgeName","badgeAge","badgeGroup","badgeCare","badgeId"])byId(key).textContent="";
  const canvas=byId("code");
  canvas.getContext("2d").clearRect(0,0,canvas.width,canvas.height);
  for(const pad of signaturePads.values())pad.clear();
  for(const [name]of medical)form.elements[name][0].closest("fieldset").dispatchEvent(new Event("change"));
  guardianName.dispatchEvent(new Event("input"));
  updateVbsAge();
  pendingRegistration=undefined;
  demoBadgeActive=false;
}
function showPrivateReceipt(){
  clearRegistrationData();
  byId("publicBadgePreview").hidden=true;
  byId("printBadge").hidden=true;
  byId("receiptPrivacy").hidden=false;
  vbsMessage(byId("receiptTitle"),"Registración recibida / Registration received");
  form.hidden=true;
  receipt.hidden=false;
  receipt.focus();
}
byId("again").addEventListener("click",()=>{
  clearRegistrationData();
  receipt.hidden=true;
  form.hidden=false;
  form.elements.childName.focus();
});
window.addEventListener("pagehide",()=>{
  // Shared-device privacy: erase the in-memory form if the page is left.
  clearRegistrationData();
});
