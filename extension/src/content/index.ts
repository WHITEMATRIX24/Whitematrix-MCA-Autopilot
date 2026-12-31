import { fillFormFields } from "./autofill.js";

if (!(globalThis as any).__mcaAutopilot015) {
(globalThis as any).__mcaAutopilot015 = true;
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id === chrome.runtime.id && message?.type === "MCA_PING") { sendResponse({ok:true,version:"0.1.6",path:location.pathname,controls:document.querySelectorAll("input,select,textarea").length}); return false; }
  if (sender.id !== chrome.runtime.id || !["FILL_MCA_FORM","PREVIEW_MCA_FORM"].includes(message?.type)) return false;
  try {
  const url = new URL(location.href);
  if (message.type==="PREVIEW_MCA_FORM") {
    if (url.protocol!=="https:" || !(url.hostname==="mca.gov.in" || url.hostname.endsWith(".mca.gov.in")) || !url.pathname.endsWith("/form-dir12.html")) {sendResponse({ok:false,error:"Open MCA DIR-12."});return false;}
    document.querySelectorAll("[data-mca-demo]").forEach(e=>e.remove());
    const norm=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]/g,"");
    const filled:string[]=[], unmatched:string[]=[], skipped:string[]=[], ambiguous:string[]=[];
    for(const f of message.fields ?? []) {
      const value=message.verifiedValues?.[f.fieldKey];
      if(!value || f.manualOnly || /otp|captcha|signature|password|declaration|dsc/i.test(f.fieldKey)){skipped.push(f.fieldKey);continue;}
      const aliases:Record<string,string[]>={cin:["Corporate Identity Number (CIN) of company"],companyName:["Name of the company"],din:["Director Identification Number (DIN)"],directorName:["Name","Full Name of Director"],directorEmail:["E-mail ID of director"],designation:["Designation"],effectiveDate:["Date of appointment or cessation"]};
      const clean=(v:unknown)=>norm(String(v ?? "").replace(/^\s*\d*\s*\([a-z]+\)\s*/i,""));
      const names=[f.fieldKey,f.fieldLabel,f.label,...(aliases[f.fieldKey]??[])].map(clean).filter(Boolean);
      const matches=Array.from(document.querySelectorAll<HTMLInputElement>("input,textarea,select")).filter(e=>{
        if(!["text","email","tel","number","date","textarea","select-one"].includes(e.type)||!e.getClientRects().length||e.value) return false;
        const labels=[e.id,e.name,e.getAttribute("aria-label")??"",...Array.from(e.labels??[],l=>l.textContent??""),...(e.getAttribute("aria-labelledby")??"").split(/\s+/).map(id=>document.getElementById(id)?.textContent??"")];
        let parent=e.parentElement;
        for(let depth=0;parent&&depth<4;depth++,parent=parent.parentElement){
          if(parent.querySelectorAll("input,textarea,select").length!==1)break;
          labels.push(parent.textContent??"");
        }
        return labels.some(x=>names.includes(clean(x)));
      });
      if(matches.length!==1){(matches.length?ambiguous:unmatched).push(f.fieldKey);continue;}
      const e=matches[0],r=e.getBoundingClientRect(),overlay=document.createElement("div");
      overlay.dataset.mcaDemo="true";overlay.textContent=String(value);Object.assign(overlay.style,{position:"absolute",left:(r.left+scrollX)+"px",top:(r.top+scrollY)+"px",width:r.width+"px",height:r.height+"px",background:"#fff8dc",color:"#222",border:"2px dashed #a16207",boxSizing:"border-box",padding:"8px",zIndex:"2147483646",pointerEvents:"none",overflow:"hidden"});document.body.append(overlay);filled.push(f.fieldKey);
    }
    const banner=document.createElement("div");banner.dataset.mcaDemo="true";banner.textContent="MCA AUTOPILOT DEMO — visual preview only · "+filled.length+" matched fields · no form values changed";Object.assign(banner.style,{position:"fixed",bottom:"0",left:"0",right:"0",background:"#78350f",color:"white",padding:"12px",zIndex:"2147483647",textAlign:"center",pointerEvents:"none"});document.body.append(banner);
    sendResponse({ok:true,report:{filled,skipped,unmatched,ambiguous,pausedForReview:true}});return false;
  }

  if (url.protocol==="https:" && (url.hostname==="mca.gov.in" || url.hostname.endsWith(".mca.gov.in")) && url.pathname.endsWith("/form-dir12.html")) {
    const expected=String(message.cin).trim().toUpperCase();
    const ids=Array.from(document.querySelectorAll<HTMLInputElement>("input")).filter(el=>el.getClientRects().length && [el.id,el.name,el.getAttribute("aria-label")??"",...Array.from(el.labels??[],l=>l.textContent??"")].some(x=>/cin|corporate identity number/i.test(x)));
    if (message.url!==url.href || message.formType!=="DIR-12" || message.formVersion!=="2026.1" || message.synthetic!==false || !/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/.test(expected) || message.verifiedValues?.cin?.trim().toUpperCase()!==expected || ids.length!==1 || (ids[0].value.trim()!=="" && ids[0].value.trim().toUpperCase()!==expected)) {
      sendResponse({ok:false,error:"Use a real verified DIR-12 filing. The CIN field must be uniquely identifiable and empty or matching."});return false;
    }
    sendResponse({ok:true,report:fillFormFields(document,message.fields,message.verifiedValues,document,true,true)});return false;
  }
  const form = document.querySelector("form#dir12-mock-form");
  const identifiers = form?.querySelectorAll<HTMLInputElement>("input#cin");
  const cin = identifiers?.length === 1 ? identifiers[0].value.trim().toUpperCase() : undefined;
  const expected = String(message.cin).trim().toUpperCase();
  // The local fixture is the only DOM contract verified for writes.
  if (!["localhost","127.0.0.1"].includes(url.hostname) ||
      !url.pathname.endsWith("/dir12-mock.html") || url.href !== message.url ||
      message.formType !== "DIR-12" || message.formVersion !== "2026.1" ||
      !form || cin === undefined || (cin !== "" && cin !== expected) || !expected ||
      message.verifiedValues?.cin?.trim().toUpperCase() !== expected) {
    sendResponse({ok:false,error:"Open the DIR-12 test form with a blank CIN or the selected company’s CIN."});
    return false;
  }
  sendResponse({ok:true,report:fillFormFields(document,message.fields,message.verifiedValues,form,true)});
  return false;
  } catch (error) { sendResponse({ok:false,error:"Field recognition failed: "+(error instanceof Error ? error.message : String(error))}); return false; }
});
}
