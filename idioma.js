// Local bilingual UI: only display language is managed; no registrations are stored here.
(() => {
  const select=document.getElementById("language");
  const parts=value=>{
    if(Array.isArray(value))return [String(value[0]??""),String(value[1]??value[0]??"")];
    const text=String(value??"");
    const separator=text.includes(" / ")?" / ":text.includes(" · ")?" · ":null;
    if(!separator)return [text,text];
    const at=text.indexOf(separator);
    return [text.slice(0,at),text.slice(at+separator.length)];
  };
  const language=()=>document.documentElement.lang==="en"?"en":"es";
  const setMessage=(node,value)=>{
    const [es,en]=parts(value);
    node.dataset.es=es;
    node.dataset.en=en;
    node.textContent=language()==="en"?en:es;
  };
  window.vbsParts=parts;
  window.vbsText=value=>{const span=document.createElement("span");setMessage(span,value);return span};
  window.vbsMessage=setMessage;
  const setLanguage=lang=>{
    document.documentElement.lang=lang==="en"?"en":"es";
    if(select)select.value=language();
    for(const node of document.querySelectorAll("[data-en]")){
      if(!Object.hasOwn(node.dataset,"es"))node.dataset.es=node.textContent;
      node.textContent=language()==="en"?node.dataset.en:node.dataset.es;
    }
    for(const node of document.querySelectorAll("p[lang]"))node.hidden=node.lang!==language();
    for(const node of document.querySelectorAll("[data-en-label]")){
      if(!Object.hasOwn(node.dataset,"esLabel"))node.dataset.esLabel=node.getAttribute("aria-label")||"";
      node.setAttribute("aria-label",language()==="en"?node.dataset.enLabel:node.dataset.esLabel);
    }
    const form=document.getElementById("manual-form");
    if(form)form.href=language()==="en"?"VBS-2027-formulario-EN.pdf":"VBS-2027-formulario-ES.pdf";
  };
  select?.addEventListener("change",()=>setLanguage(select.value));
  document.addEventListener("DOMContentLoaded",()=>setLanguage(select?.value||"es"));
})();
