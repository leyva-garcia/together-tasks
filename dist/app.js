import { setupVoice } from './voice.js';
const $=id=>document.getElementById(id), config=window.TOGETHER_CONFIG||{};
const cancelVoice=setupVoice($);
const configured=Boolean(config.supabaseUrl&&config.supabaseKey);
const cloud=configured && !new URLSearchParams(location.search).has("local");
if(configured){
 const modeLink=document.createElement("a");
 modeLink.href=cloud?"?local":"./";
 modeLink.textContent=cloud?"Use locally":"Shared lists";
 modeLink.className="text-button";
 $("mode").after(modeLink);
}
const storageKey="together-tasks-v1";
const uid=()=>crypto.randomUUID?.() || crypto.getRandomValues(new Uint32Array(4)).join("-");
let subscribedGroup="",displayedGroup,db,session,channel,groups=[],tasks=[],groupId="",busy=false,undoAction=null;
const saved=()=>{try{return JSON.parse(localStorage.getItem(storageKey))}catch{return null}};
let local=saved()||{groups:[{id:"family",name:"Family"}],groupId:"family",tasks:[
{id:uid(),group_id:"family",title:"Grocery shopping",assignee:"Tom",done:false,created_at:new Date().toISOString()},
{id:uid(),group_id:"family",title:"Water the plants",assignee:"Maria",done:false,created_at:new Date().toISOString()},
{id:uid(),group_id:"family",title:"Pay the electricity bill",assignee:"",done:true,created_at:new Date().toISOString()}]};
function persist(){localStorage.setItem(storageKey,JSON.stringify(local))}
function say(message){$("notice").textContent=message}
function fail(error){say(cloud&&!navigator.onLine?"You're offline. Shared lists need a connection.":error?.message||String(error))}
function render(){
 if(displayedGroup!==groupId){
  displayedGroup=groupId;cancelVoice();clearUndo();
 }
 const g=groups.find(g=>g.id===groupId);
 $("group").replaceChildren(...groups.map(g=>{const o=document.createElement("option");o.value=g.id;o.textContent=g.name;return o}));
 $("group").value=groupId;
 const active=tasks.filter(t=>t.group_id===groupId), done=active.filter(t=>t.done).length;
 $("count").textContent=active.length?done+" of "+active.length+" complete":"A fresh start";
 $("meter").style.setProperty("--progress",(active.length?done/active.length*100:0)+"%");
 const showing=active.sort((a,b)=>Number(a.done)-Number(b.done)||a.created_at.localeCompare(b.created_at));
 $("tasks").replaceChildren();$("done-tasks").replaceChildren();$("completed").hidden=!done;$("completed-label").textContent="Done ("+done+")";
 for(const t of showing){
  const li=document.createElement("li");li.className=t.done?"done":"";
  const check=document.createElement("button");check.className="check";check.type="button";check.textContent=t.done?"✓":"";check.setAttribute("aria-label",(t.done?"Reopen: ":"Complete: ")+t.title);check.setAttribute("aria-pressed",String(t.done));check.onclick=()=>mutate(t,"toggle");
  const wrap=document.createElement("div");wrap.className="task-text";
  const title=document.createElement("span");title.className="task-title";title.textContent=t.title;wrap.append(title);
  if(t.assignee){const a=document.createElement("span");a.className="assignee";a.textContent=t.assignee;wrap.append(a)}
  const del=document.createElement("button");del.className="delete";del.textContent="×";del.type="button";del.setAttribute("aria-label","Delete: "+t.title);del.onclick=()=>mutate(t,"delete");
  li.append(check,wrap,del);$(t.done?"done-tasks":"tasks").append(li);
 }
 $("empty").hidden=showing.length>0;
 $("mic").disabled=$("task").disabled=$("assignee").disabled=$("add").disabled=!g||busy;
 $("group").disabled=busy||!groups.length;
 $("groups").disabled=busy||(cloud&&!session);
 $("invite-panel").hidden=!cloud||!g?.invite_code;
 $("copy-code").textContent=g?.invite_code||"";
 $("owner-panel").hidden=!ownsGroup();
}
const ownsGroup=()=>Boolean(cloud&&session&&groups.find(g=>g.id===groupId)?.created_by===session.user.id);
function localLoad(){groups=local.groups;tasks=local.tasks;groupId=local.groupId;persist();render()}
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
   if(expected.removed_at ? active : active?.done!==expected.done)clearUndo();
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
 await getGroups().catch(fail);
}
document.addEventListener("visibilitychange",resume);
addEventListener("online",resume);
addEventListener("offline",resume);
function clearUndo(){
 undoAction=null;
 $("undo-bar").hidden=true;
 $("undo-text").textContent="";
}
function offerUndo(label,callback,expected){
 undoAction={callback,expected};
 $("undo-text").textContent=label;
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
 $("group-message").textContent="";$("members").replaceChildren();$("group-dialog").showModal();
 // Another member may have changed the code or the member list.
 if(cloud)try{await getGroups();await showMembers()}catch(e){$("group-message").textContent=e.message}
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
  const label=m.name||m.email||"Member";
  wrap.className="task-text";name.className="task-title";name.textContent=label+(m.is_owner?" (you)":"");wrap.append(name);
  if(m.name&&m.email){const email=document.createElement("span");email.className="assignee";email.textContent=m.email;wrap.append(email)}
  li.append(wrap);
  if(!m.is_owner){
   const remove=document.createElement("button");remove.type="button";remove.className="outline";remove.textContent="Remove";remove.setAttribute("aria-label","Remove "+label);
   remove.onclick=()=>changeCode(remove,"Remove "+label+"? The invitation code will also change so they can't use the old one to rejoin.","remove_task_group_member",{gid,member:m.user_id},label+" was removed. The invitation code changed.");
   li.append(remove);
  }
  return li;
 }));
}
async function changeCode(button,question,action,args,message){
 if(!confirm(question))return;
 button.disabled=true;
 try{
  const code=await rpc(action,args),g=groups.find(g=>g.id===args.gid);
  if(g)g.invite_code=code;
  render();$("group-message").textContent=message;
  await showMembers();
 }catch(e){$("group-message").textContent=e.message}finally{button.disabled=false}
}
$("new-code").onclick=()=>changeCode($("new-code"),"Generate a new code? The old code will stop working. Current members stay in the list.","rotate_task_group_code",{gid:groupId},"New invitation code ready. The old one no longer works.");
$("copy-lists").onclick=async()=>{
 const text=JSON.stringify({app:"together-tasks",version:1,groups:local.groups,tasks:local.tasks});
 try{await navigator.clipboard.writeText(text);$("group-message").textContent="Lists copied. Paste them in the other app."}
 catch{$("backup").value=text;$("backup").select();$("group-message").textContent="Copy the selected text, then paste it in the other app."}
};
$("import-lists").onsubmit=e=>{
 e.preventDefault();
 try{
  const added=importLists($("backup").value);
  $("backup").value="";localLoad();$("group-message").textContent=added+(added===1?" task added.":" tasks added.");
 }catch{$("group-message").textContent="That doesn't look like copied lists. Copy them again and paste all of the text."}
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
 if(cloud){if(!session)throw Error("Sign in first.");const {data,error}=await db.rpc("create_task_group",{group_name:name});if(error)throw error;await getGroups(data)}
 else{const g={id:uid(),name};local.groups.push(g);local.groupId=g.id;localLoad()}
 $("new-group").value="";$("group-dialog").close();
 }catch(err){$("group-message").textContent=err.message}
};
$("join-group").onsubmit=async e=>{e.preventDefault();try{if(!session)throw Error("Sign in first.");const {data,error}=await db.rpc("join_task_group",{code:$("invite").value.trim()});if(error)throw error;await getGroups(data);$("invite").value="";$("group-dialog").close()}catch(err){$("group-message").textContent=err.message}};
$("copy-code").onclick=async()=>{try{await navigator.clipboard.writeText($("copy-code").textContent);$("group-message").textContent="Invitation code copied."}catch{$("group-message").textContent="Copy the visible invitation code."}};
async function init(){
 if(!cloud){
  $("mode").textContent="Local preview";say("Demo mode · Changes are saved on this device only.");
  $("join-group").hidden=true;$("transfer").hidden=false;$("share-help").textContent="This preview saves tasks in your browser. Choose Shared lists to sign in when cloud sharing is configured.";localLoad();return;
 }
 $("mode").textContent="Cloud mode";$("share-help").textContent="Sign in with Google and choose Manage to create a list or join one with a code. To invite someone, open Manage and tap your code to copy it. Share it privately. Anyone with the code can sign in and join.";
 $("account").hidden=false;
 try{
 const {createClient}=await import("https://esm.sh/@supabase/supabase-js@2.49.4");
 db=createClient(config.supabaseUrl,config.supabaseKey);
 $("account").onclick=async()=>{
 try{if(session){const {error}=await db.auth.signOut();if(error)throw error}
 else{const {error}=await db.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+location.pathname}});if(error)throw error}}catch(e){fail(e)}
 };
 db.auth.onAuthStateChange((event,newSession)=>{
 const was=session?.user.id;session=newSession;$("account").textContent=session?"Sign out":"Sign in with Google";
 if(!session){cancelVoice();$("task").value=$("assignee").value=$("invite").value=$("new-group").value="";$("group-dialog").close();groupId="";groups=[];tasks=[];if(channel){db.removeChannel(channel);channel=null}say("Sign in with Google to access your lists.");render()}
 else if(was!==session.user.id||event==="INITIAL_SESSION"){say("Connected · Shared lists sync automatically.");setTimeout(()=>getGroups().catch(fail),0)}
 });
 }catch(e){fail(e);render();addEventListener("online",()=>location.reload(),{once:true})}
}
render();init();




