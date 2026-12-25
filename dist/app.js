import { setupVoice } from './voice.js';
import { t, setText, onLanguageChange } from './language.js';
const $=id=>document.getElementById(id), config=window.TOGETHER_CONFIG||{};
const cancelVoice=setupVoice($);
const configured=Boolean(config.supabaseUrl&&config.supabaseKey);
const cloud=configured && !new URLSearchParams(location.search).has("local");
if(configured){
 const modeLink=document.createElement("a");
 modeLink.href=cloud?"?local":"./";
 setText(modeLink,cloud?"Switch to private lists":"Switch to shared lists");
 modeLink.className="text-button";
 $("mode").after(modeLink);
}
const storageKey="together-tasks-v1";
const uid=()=>crypto.randomUUID?.() || crypto.getRandomValues(new Uint32Array(4)).join("-");
let justCreated=false,subscribedGroup="",displayedGroup,db,session,channel,groups=[],tasks=[],groupId="",busy=false,undoAction=null;
const saved=()=>{try{return JSON.parse(localStorage.getItem(storageKey))}catch{return null}};
let local=saved()||{groups:[{id:"family",name:t("Family")}],groupId:"family",tasks:[
{id:uid(),group_id:"family",title:t("Grocery shopping"),assignee:"Tom",done:false,created_at:new Date().toISOString()},
{id:uid(),group_id:"family",title:t("Water the plants"),assignee:"Maria",done:false,created_at:new Date().toISOString()},
{id:uid(),group_id:"family",title:t("Pay the electricity bill"),assignee:"",done:true,created_at:new Date().toISOString()}]};
function persist(){localStorage.setItem(storageKey,JSON.stringify(local))}
function say(message,values){setText($("notice"),message,values)}
function fail(error){say(cloud&&!navigator.onLine?"You're offline. Shared lists need a connection.":error?.message||String(error))}
function render(){
 if(displayedGroup!==groupId){
  displayedGroup=groupId;cancelVoice();clearUndo();
 }
 const g=groups.find(g=>g.id===groupId);
 $("group").replaceChildren(...groups.map(g=>{const o=document.createElement("option");o.value=g.id;o.textContent=g.name;return o}));
 $("group").value=groupId;
 const active=tasks.filter(t=>t.group_id===groupId), done=active.filter(t=>t.done).length;
 setText($("count"),active.length?"{done} of {total} complete":"A fresh start",{done,total:active.length});
 $("meter").style.setProperty("--progress",(active.length?done/active.length*100:0)+"%");
 const showing=active.sort((a,b)=>Number(a.done)-Number(b.done)||a.created_at.localeCompare(b.created_at));
 $("tasks").replaceChildren();$("done-tasks").replaceChildren();$("completed").hidden=!done;setText($("completed-label"),"Done ({count})",{count:done});
 for(const task of showing){
  const li=document.createElement("li");li.className=task.done?"done":"";
  const check=document.createElement("button");check.className="check";check.type="button";check.textContent=task.done?"✓":"";check.setAttribute("aria-label",t(task.done?"Reopen: {title}":"Complete: {title}",{title:task.title}));check.setAttribute("aria-pressed",String(task.done));check.onclick=()=>mutate(task,"toggle");
  const text=document.createElement("button");text.className="task-text";text.type="button";text.setAttribute("aria-label",t("Assign: {title}",{title:task.title})+(task.assignee?" · "+task.assignee:""));text.onclick=event=>tapTask(task,event);
  const title=document.createElement("span");title.className="task-title";title.textContent=task.title;text.append(title);
  if(task.assignee||!task.done){const person=document.createElement("span");person.className=task.assignee?"assignee":"assignee unassigned";person.textContent=task.assignee||t("Tap to assign");text.append(person)}
  const del=document.createElement("button");del.className="delete";del.textContent="×";del.type="button";del.setAttribute("aria-label",t("Delete: {title}",{title:task.title}));del.onclick=()=>mutate(task,"delete");
  li.append(check,text,del);$(task.done?"done-tasks":"tasks").append(li);
 }
 $("empty").hidden=showing.length>0;
 $("mic").disabled=$("task").disabled=$("assignee").disabled=$("add").disabled=!g||busy;
 $("group").disabled=busy||!groups.length;
 $("groups").disabled=busy||(cloud&&!session);
 $("invite-panel").hidden=!cloud||!g?.invite_code;
 $("copy-code").textContent=g?.invite_code||"";
 $("owner-panel").hidden=justCreated||!ownsGroup();
 $("new-list").hidden=justCreated;$("finish").hidden=!justCreated;$("group-dialog").classList.toggle("just-created",justCreated);
 setText($("group-title"),justCreated?"List created":"Manage lists");
 $("current-list").hidden=!g;$("delete-list").hidden=justCreated||!g||(cloud&&!ownsGroup());
 setText($("current-title"),justCreated?"Now invite people to {name}":"This list: {name}",{name:g?.name||""});
}
const ownsGroup=()=>Boolean(cloud&&session&&groups.find(g=>g.id===groupId)?.created_by===session.user.id);
function localLoad(){
 if(!local.groups.some(g=>g.id===local.groupId))local.groupId=local.groups[0]?.id||"";
 groups=local.groups;tasks=local.tasks;groupId=local.groupId;persist();render()}
let request=0;
async function getGroups(preferred){
 const user=session?.user.id;
 if(!user)return;
 const {data,error}=await db.from("groups").select("*").order("created_at");
 if(user!==session?.user.id)return;
 if(error)throw error;groups=data;if(preferred)groupId=preferred;
 say(groups.length?"Connected · Shared lists sync automatically.":"Choose Manage to create a list or join with a code.");
 if(!groups.some(g=>g.id===groupId))groupId=groups[0]?.id||"";
 // Keep a healthy subscription so the list doesn't flicker on every refresh.
 if(groupId&&groupId===subscribedGroup&&channel&&!["closed","errored"].includes(channel.state)){render();await getTasks()}
 else await subscribe();
}
async function getTasks(){
 if(!groupId){tasks=[];render();return}
 const current=groupId, ticket=++request;
 const {data,error}=await db.from("tasks").select("*").eq("group_id",current).is("removed_at",null).order("created_at");
 if(error)throw error;
 if(ticket===request && current===groupId){
  tasks=data;
  const expected=undoAction?.expected;
  if(expected){
   const active=tasks.find(task=>task.id===expected.id);
   if(expected.removed_at ? active : "assignee" in expected ? active?.assignee!==expected.assignee : active?.done!==expected.done)clearUndo();
  }
  render();
 }
}
async function subscribe(){
 subscribedGroup=groupId;tasks=[];render();
 if(channel){db.removeChannel(channel);channel=null}
 if(!groupId){tasks=[];render();return}
 // Subscribe to inserts and updates in this group; removals are soft deletes.
 channel=db.channel("tasks-"+groupId).on("postgres_changes",{event:"INSERT",schema:"public",table:"tasks",filter:"group_id=eq."+groupId},()=>getTasks().catch(fail)).on("postgres_changes",{event:"UPDATE",schema:"public",table:"tasks",filter:"group_id=eq."+groupId},()=>getTasks().catch(fail)).subscribe(status=>{if(status==="SUBSCRIBED")getTasks().catch(fail);if(status==="CHANNEL_ERROR")say("Live updates interrupted. Reconnecting…")});
 await getTasks();
}
// Installed apps have no refresh button, so catch up on return or reconnection.
async function resume(){
 if(!cloud||!session||document.hidden||busy)return;
 if(!navigator.onLine)return fail();
 await getGroups().then(offerInvite).catch(fail);
}
document.addEventListener("visibilitychange",resume);
addEventListener("online",resume);
addEventListener("offline",resume);
function clearUndo(){
 undoAction=null;
 $("undo-bar").hidden=true;
 setText($("undo-text"),"");
}
function offerUndo(label,callback,expected,values){
 undoAction={callback,expected};
 setText($("undo-text"),label,values);
 $("undo-bar").hidden=false;
}
$("undo").onclick=async()=>{
 const action=undoAction;
 clearUndo();
 try{await action?.callback()}catch(e){fail(e)}
};
// Check the saved state in the write itself, even if Realtime hasn't arrived yet.
async function updateTask(expected,changes){
 let query=db.from("tasks").update(changes).eq("id",expected.id).eq("done",expected.done);
 query=expected.removed_at ? query.eq("removed_at",expected.removed_at) : query.is("removed_at",null);
 const {data,error}=await query.select("id,done,removed_at").maybeSingle();
 if(error)throw error;
 return data;
}
async function mutate(t,op){
 try{
 const prior={...t};
 if(!cloud){
  if(op==="delete")local.tasks=local.tasks.filter(x=>x.id!==t.id);else t.done=!t.done;localLoad();
  offerUndo(op==="delete"?"Task removed":t.done?"Task completed":"Task reopened",async()=>{if(op==="delete"){if(!local.tasks.some(x=>x.id===prior.id))local.tasks.push(prior)}else{const current=local.tasks.find(x=>x.id===prior.id);if(current)current.done=prior.done}localLoad()});return;
 }
 const update=op==="delete"?{removed_at:new Date().toISOString()}:{done:!t.done};
 const savedTask=await updateTask(prior,update);
 if(groupId!==prior.group_id)return;
 if(savedTask){
  const label=op==="delete"?"Task removed":savedTask.done?"Task completed":"Task reopened";
  offerUndo(label,async()=>{
   await updateTask(savedTask,op==="delete"?{removed_at:null}:{done:prior.done});
   await getTasks();
  },savedTask);
 }
 await getTasks();
 }catch(e){fail(e)}
}
// One tap assigns; a second tap within 300 ms completes instead.
let tap=null;
function tapTask(task,event){
 // Keyboard and screen reader activation has no double tap.
 if(event.detail===0)return openAssign(task);
 const second=tap?.id===task.id;
 clearTimeout(tap?.timer);tap=null;
 if(second)return mutate(task,"toggle");
 tap={id:task.id,timer:setTimeout(()=>{tap=null;openAssign(task)},300)};
}
let assigning=null;
function openAssign(task){
 if(document.querySelector("dialog[open]")||task.group_id!==groupId)return;
 assigning={...task};
 $("assign-title").textContent=task.title;
 $("assign-name").value=task.assignee;
 const people=[...new Set(tasks.filter(x=>x.group_id===groupId&&x.assignee).map(x=>x.assignee))].sort();
 $("people").replaceChildren(...people.map(name=>{const option=document.createElement("option");option.value=name;return option}));
 $("assign-dialog").showModal();$("assign-name").select();
}
$("assign-form").onsubmit=async event=>{
 event.preventDefault();
 const task=assigning,assignee=$("assign-name").value.trim();
 $("assign-dialog").close();
 if(!task||assignee===task.assignee)return;
 try{
  if(!await saveAssignee(task,assignee))return say("Someone else changed this task. Please try again.");
  if(groupId!==task.group_id)return;
  offerUndo(assignee?"Task assigned to {name}":"Task unassigned",()=>saveAssignee({...task,assignee},task.assignee),{id:task.id,assignee},{name:assignee});
 }catch(e){e?.code==="42501"?say("Assigning needs a database update. Ask the person who runs this app."):fail(e)}
};
async function saveAssignee(expected,assignee){
 if(!cloud){
  const task=local.tasks.find(x=>x.id===expected.id);
  if(task)task.assignee=assignee;
  localLoad();return Boolean(task);
 }
 // Only replace the name this person saw, so simultaneous changes aren't lost.
 const {data,error}=await db.from("tasks").update({assignee}).eq("id",expected.id).eq("assignee",expected.assignee).is("removed_at",null).select("id").maybeSingle();
 if(error)throw error;
 await getTasks();
 return Boolean(data);
}
$("add-form").addEventListener("submit",async e=>{
 e.preventDefault();if(busy||!groupId)return;
 const title=$("task").value.trim(),assignee=$("assignee").value.trim();if(!title)return;
 cancelVoice();busy=true;render();
 try{
 const item={group_id:groupId,title,assignee,done:false};
 if(cloud){const {error}=await db.from("tasks").insert(item);if(error)throw error;await getTasks()}
 else{local.tasks.push({...item,id:uid(),created_at:new Date().toISOString()});localLoad()}
 $("task").value="";$("assignee").value="";
 }catch(e){fail(e)}finally{busy=false;render();$("task").focus()}
});

$("group").onchange=async()=>{clearUndo();groupId=$("group").value;if(cloud)await subscribe().catch(fail);else{local.groupId=groupId;localLoad()}};
$("groups").onclick=async()=>{
 justCreated=false;render();
 setText($("group-message"),"");$("members").replaceChildren();$("group-dialog").showModal();
 // Another member may have changed the code or the member list.
 if(cloud)try{await getGroups();await showMembers()}catch(e){setText($("group-message"),e.message)}
};
async function rpc(name,args){const {data,error}=await db.rpc(name,args);if(error)throw error;return data}
async function showMembers(){
 const gid=groupId;
 $("members").replaceChildren();
 if(!ownsGroup())return;
 const members=await rpc("list_task_group_members",{gid});
 if(gid!==groupId||!ownsGroup())return;
 $("members").replaceChildren(...members.map(m=>{
  const li=document.createElement("li"),wrap=document.createElement("div"),name=document.createElement("span");
  const label=m.name||m.email||t("Member");
  wrap.className="task-text";name.className="task-title";name.textContent=m.is_owner?t("{name} (you)",{name:label}):label;wrap.append(name);
  if(m.name&&m.email){const email=document.createElement("span");email.className="assignee";email.textContent=m.email;wrap.append(email)}
  li.append(wrap);
  if(!m.is_owner){
   const remove=document.createElement("button");remove.type="button";remove.className="outline";remove.textContent=t("Remove");remove.setAttribute("aria-label",t("Remove {name}",{name:label}));
   remove.onclick=()=>changeCode(remove,"Remove {name}? The invitation code will also change so they can't use the old one to rejoin.","remove_task_group_member",{gid,member:m.user_id},"{name} was removed. The invitation code changed.",{name:label});
   li.append(remove);
  }
  return li;
 }));
}
$("delete-list").onclick=async()=>{
 const g=groups.find(g=>g.id===groupId);
 if(!g)return;
 const count=tasks.filter(x=>x.group_id===g.id).length;
 if(!confirm(t(cloud?"Delete {name}? Its tasks ({count}) will be permanently deleted for every member. This can't be undone.":"Delete {name}? Its tasks ({count}) will be permanently deleted. This can't be undone.",{name:g.name,count})))return;
 $("delete-list").disabled=true;
 try{
  if(cloud){await rpc("delete_task_group",{gid:g.id});$("group-dialog").close();await getGroups()}
  else{
   local.groups=local.groups.filter(x=>x.id!==g.id);local.tasks=local.tasks.filter(x=>x.group_id!==g.id);
   localLoad();$("group-dialog").close();
  }
  say("{name} was deleted.",{name:g.name});
 }catch(e){
  // PGRST202 means the database doesn't have this function yet.
  const message=e.code==="PGRST202"?"Deleting needs a database update. Ask the person who runs this app.":e.message;
  if($("group-dialog").open)setText($("group-message"),message);else fail(e);
 }finally{$("delete-list").disabled=false}
};
async function changeCode(button,question,action,args,message,values){
 if(!confirm(t(question,values)))return;
 button.disabled=true;
 try{
  const code=await rpc(action,args),g=groups.find(g=>g.id===args.gid);
  if(g)g.invite_code=code;
  render();setText($("group-message"),message,values);
  await showMembers();
 }catch(e){setText($("group-message"),e.message)}finally{button.disabled=false}
}
$("new-code").onclick=()=>changeCode($("new-code"),"Generate a new code? The old code will stop working. Current members stay in the list.","rotate_task_group_code",{gid:groupId},"New invitation code ready. The old one no longer works.");
$("copy-lists").onclick=async()=>{
 const text=JSON.stringify({app:"together-tasks",version:1,groups:local.groups,tasks:local.tasks});
 try{await navigator.clipboard.writeText(text);setText($("group-message"),"Lists copied. Paste them in the other app.")}
 catch{$("backup").value=text;$("backup").select();setText($("group-message"),"Copy the selected text, then paste it in the other app.")}
};
$("import-lists").onsubmit=e=>{
 e.preventDefault();
 try{
  const added=importLists($("backup").value);
  $("backup").value="";localLoad();setText($("group-message"),added===1?"1 task added.":"{count} tasks added.",{count:added});
 }catch{setText($("group-message"),"That doesn't look like copied lists. Copy them again and paste all of the text.")}
};
function importLists(text){
 const data=JSON.parse(text);
 if(data?.app!=="together-tasks"||data.version!==1)throw Error("Unknown format");
 const id=value=>{if(typeof value!=="string"||!value||value.length>100)throw Error("Invalid id");return value};
 const words=(value,max)=>{if(typeof value!=="string"||value.length>max)throw Error("Invalid text");return value.trim()};
 const required=(value,max)=>words(value,max)||(()=>{throw Error("Missing text")})();
 // Check everything before changing any saved list.
 const newGroups=data.groups.map(g=>({id:id(g.id),name:required(g.name,80)}));
 const known=new Set(newGroups.map(g=>g.id));
 const newTasks=data.tasks.map(t=>{
  if(!known.has(t.group_id))throw Error("Unknown list");
  return {id:id(t.id),group_id:t.group_id,title:required(t.title,240),assignee:words(t.assignee,60),done:t.done===true,created_at:new Date(t.created_at).toISOString()};
 });
 const groupIds=new Set(local.groups.map(g=>g.id)),taskIds=new Set(local.tasks.map(t=>t.id));
 // Every browser starts with the same sample tasks under different ids.
 const key=t=>JSON.stringify([t.group_id,t.title,t.assignee]),existing=new Set(local.tasks.map(key));
 for(const g of newGroups)if(!groupIds.has(g.id)){groupIds.add(g.id);local.groups.push(g)}
 let added=0;
 for(const t of newTasks)if(!taskIds.has(t.id)&&!existing.has(key(t))){taskIds.add(t.id);local.tasks.push(t);added++}
 return added;
}
$("help").onclick=()=>$("help-dialog").showModal();
$("create-group").onsubmit=async e=>{
 e.preventDefault();try{const name=$("new-group").value.trim();if(!name)return;
 if(cloud){if(!session)throw Error("Sign in first.");const {data,error}=await db.rpc("create_task_group",{group_name:name});if(error)throw error;await getGroups(data);
  // Creating is step one; stay open so sharing is the obvious next step.
  $("new-group").value="";setText($("group-message"),"");justCreated=true;render();$("share-invite").focus();return}
 else{const g={id:uid(),name};local.groups.push(g);local.groupId=g.id;localLoad()}
 $("new-group").value="";$("group-dialog").close();
 }catch(err){setText($("group-message"),err.message)}
};
$("join-group").onsubmit=async e=>{e.preventDefault();try{if(!session)throw Error("Sign in first.");const {data,error}=await db.rpc("join_task_group",{code:$("invite").value.trim()});if(error)throw error;await getGroups(data);$("invite").value="";$("group-dialog").close()}catch(err){setText($("group-message"),err.message)}};
$("copy-code").onclick=async()=>{try{await navigator.clipboard.writeText($("copy-code").textContent);setText($("group-message"),"Invitation code copied.")}catch{setText($("group-message"),"Copy the visible invitation code.")}};
$("share-invite").onclick=async()=>{
 const g=groups.find(g=>g.id===groupId);
 if(!g?.invite_code)return;
 // Browsers don't send the part after # to the server.
 const link=location.origin+location.pathname+"#join="+g.invite_code;
 const text=t("Join my list \"{name}\" on Together Tasks:",{name:g.name});
 if(navigator.share)try{await navigator.share({title:"Together Tasks",text,url:link});return}catch(e){if(e.name==="AbortError")return}
 try{await navigator.clipboard.writeText(text+" "+link);setText($("group-message"),"Invitation link copied. Paste it in a message.")}
 catch{setText($("group-message"),"Copy this link: {link}",{link})}
};
// Keep an opened invitation in this tab while Google sign-in leaves and returns.
const inviteKey="together-invite";
let invitation="";
try{invitation=sessionStorage.getItem(inviteKey)||""}catch{}
function setInvitation(code){
 invitation=code;
 try{if(code)sessionStorage.setItem(inviteKey,code);else sessionStorage.removeItem(inviteKey)}catch{}
}
function readInviteLink(){
 const code=location.hash.match(/^#join=([\w-]{1,64})$/)?.[1];
 if(!code)return;
 setInvitation(code);
 history.replaceState(null,"",location.pathname+location.search);
 if(!cloud&&configured)location.replace("./");
}
readInviteLink();
addEventListener("hashchange",()=>{readInviteLink();if(db)offerInvite()});
function offerInvite(){
 if(!cloud||!invitation)return;
 const joined=groups.find(g=>g.invite_code===invitation);
 if(joined){
  setInvitation("");$("join-dialog").close();
  getGroups(joined.id).then(()=>say("You're already in {name}.",{name:joined.name})).catch(fail);
  return;
 }
 setText($("accept"),session?"Join list":"Sign in with Google to join");
 $("accept").hidden=false;setText($("join-message"),"");
 if($("join-dialog").open)return;
 for(const dialog of document.querySelectorAll("dialog[open]"))dialog.close();
 $("join-dialog").showModal();
}
$("join-dialog").onclose=()=>setInvitation("");
$("accept-invite").onsubmit=async event=>{
 event.preventDefault();
 $("accept").disabled=true;
 try{
  if(!session)return await signIn();
  const id=await rpc("join_task_group",{code:invitation});
  $("join-dialog").close();
  await getGroups(id);
  const g=groups.find(g=>g.id===id);
  if(g)say("You joined {name}.",{name:g.name});
 }catch(e){
  const expired=e.message==="Invalid invitation code";
  if(expired)$("accept").hidden=true;
  if($("join-dialog").open)setText($("join-message"),expired?"This invitation no longer works. Ask for a new one.":e.message);else fail(e);
 }finally{$("accept").disabled=false}
};
async function signIn(){
 const {error}=await db.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+location.pathname}});
 if(error)throw error;
}
async function init(){
 if(!cloud){
  setText($("mode"),"Private lists · this device only");say("Private lists · Changes are saved on this device only.");
  $("join-group").hidden=true;$("transfer").hidden=false;setText($("share-help"),"Private lists are saved only in this browser. To share with others, tap Switch to shared lists and sign in.");localLoad();return;
 }
 setText($("mode"),"Shared lists · online");setText($("share-help"),"Sign in with Google and choose Manage to create a list or join one with a code. To invite someone, open Manage and tap Share invitation. Share it privately. Anyone with the link or code can sign in and join.");
 $("account").hidden=false;
 try{
 const {createClient}=await import("https://esm.sh/@supabase/supabase-js@2.49.4");
 db=createClient(config.supabaseUrl,config.supabaseKey);
 $("account").onclick=async()=>{
 try{if(session){const {error}=await db.auth.signOut();if(error)throw error}
 else await signIn()}catch(e){fail(e)}
 };
 db.auth.onAuthStateChange((event,newSession)=>{
 const was=session?.user.id;session=newSession;setText($("account"),session?"Sign out":"Sign in with Google");
 if(!session){cancelVoice();$("task").value=$("assignee").value=$("invite").value=$("new-group").value="";$("group-dialog").close();groupId="";groups=[];tasks=[];if(channel){db.removeChannel(channel);channel=null}say("Sign in with Google to access your lists.");render();offerInvite()}
 else if(was!==session.user.id||event==="INITIAL_SESSION"){say("Connected · Shared lists sync automatically.");setTimeout(()=>getGroups().then(offerInvite).catch(fail),0)}
 });
 }catch(e){fail(e);render();addEventListener("online",()=>location.reload(),{once:true})}
}
onLanguageChange(()=>{cancelVoice();render()});
render();init();




