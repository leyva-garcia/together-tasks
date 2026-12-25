const {chromium}=require("playwright"), assert=require("node:assert/strict");
const fakeSupabase=`
const guest=location.search==="?guest",me=guest?"u3":location.search==="?member"?"u2":"u1";
const fake=window.fake={groups:[{id:"g1",name:"Family",invite_code:"code-1",created_by:"u1"}],
 tasks:[{id:"t1",group_id:"g1",title:"Shared task",assignee:"",done:false,created_at:"2026-01-01T00:00:00Z"}],
 members:[{user_id:"u1",name:"Owner",email:"owner@example.com",is_owner:true},{user_id:"u2",name:"<img>Ana",email:"ana@example.com",is_owner:false}]};
const hidden=guest?fake.groups.splice(0):[];
let code=1;
const query=name=>{let changes;const match={},q={select:()=>q,update:c=>(changes=c,q),eq:(k,v)=>(match[k]=v,q),is:()=>q,order:async()=>({data:structuredClone(fake[name]),error:null}),
 maybeSingle:async()=>{const row=fake[name].find(r=>Object.keys(match).every(k=>r[k]===match[k]));if(row)Object.assign(row,changes);return {data:row?{...row}:null,error:null}}};return q};
export const createClient=()=>({
 auth:{onAuthStateChange:f=>setTimeout(()=>f("INITIAL_SESSION",guest&&!sessionStorage.signedIn?null:{user:{id:me}}),0),
  signInWithOAuth:async()=>{sessionStorage.signedIn=1;location.reload();return {}}},
 from:query,
 rpc:async(name,args)=>{
  if(name==="join_task_group"){
   if(args.code!=="code-1")return {error:{message:"Invalid invitation code"}};
   fake.groups.push(...hidden.splice(0));return {data:"g1"};
  }
  if(name==="create_task_group"){fake.groups.push({id:"g2",name:args.group_name,invite_code:"code-new",created_by:me});return {data:"g2"}}
  if(name==="delete_task_group"){
   if(window.oldDatabase)return {error:{code:"PGRST202",message:"Could not find the function"}};
   fake.groups=fake.groups.filter(g=>g.id!==args.gid);return {data:null};
  }
  if(name==="list_task_group_members")return {data:structuredClone(fake.members)};
  if(name==="remove_task_group_member")fake.members=fake.members.filter(m=>m.user_id!==args.member);
  return {data:fake.groups[0].invite_code="code-"+(++code)};
 },
 channel:()=>{const c={state:"joined",on:()=>c,subscribe:()=>c};return c},
 removeChannel(){}
});`;
(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true});
 try{
 const open=async(url,context=browser)=>{
 const page=await context.newPage(context!==browser?undefined:{viewport:{width:390,height:844},serviceWorkers:"block"});
 page.setDefaultTimeout(3000);
 page.on("pageerror",e=>{console.error(e);process.exitCode=1});
 await page.route("**/*",route=>{
 const url=new URL(route.request().url());
 if(url.host==="esm.sh")return route.fulfill({contentType:"text/javascript",headers:{"access-control-allow-origin":"*"},body:fakeSupabase});
 const file=url.pathname.slice(1)||"index.html";
 return /^[a-z]+\.(html|js|css)$/.test(file)?route.fulfill({path:"dist/"+file}):route.abort();
 });
 await page.goto(url);
 return page;
 };
 const p=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
 p.setDefaultTimeout(3000);
 p.on("pageerror",console.error);
 await p.route("**/*",route=>{
 const file=new URL(route.request().url()).pathname.slice(1)||"index.html";
 return /^[a-z]+\.(html|js|css)$/.test(file)?route.fulfill({path:"dist/"+file}):route.abort();
 });
 await p.addInitScript(()=>{
 window.SpeechRecognition=class {
 start(){window.rec=this}
 abort(){this.onend()}
 };
 });
 await p.goto("http://localhost:8000/?local");
 await p.selectOption("#language","es-ES");
 await p.click("#mic");
 assert.equal(await p.evaluate(()=>rec.lang),"es-ES");
 await p.evaluate(()=>rec.onresult({results:[[{transcript:"Comprar café"}]]}));
 await p.fill("#assignee","Ana");
 await p.press("#task","Enter");
 const item=p.locator("li").filter({hasText:"Comprar café"});
 await item.locator(".check").click();
 assert.equal(await item.getAttribute("class"),"done");
 await item.locator(".delete").click();
 assert.equal(await item.count(),0);
 await p.click("#undo");
 await p.reload();
 assert.match(await item.innerText(),/Ana/);
 await p.selectOption("#language","en-US");
 await p.click("#mic");
 assert.equal(await p.evaluate(()=>rec.lang),"en-US");
 await p.evaluate(()=>rec.onerror({error:"not-allowed"}));
 await p.fill("#task","Walk dog");
 await p.click("#add");
 await p.getByText("Walk dog").waitFor();
 for(const width of [320,375,390,768]){
 await p.setViewportSize({width,height:800});
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 // Move local lists into a separate browser profile, as on an iPhone.
 const backup=await p.evaluate(()=>{const {groups,tasks}=JSON.parse(localStorage.getItem("together-tasks-v1"));return JSON.stringify({app:"together-tasks",version:1,groups,tasks})});
 const other=await open("http://localhost:8000/?local");
 await other.click("#groups");
 await other.fill("#backup",'{"app":"together-tasks","version":1,"groups":[],"tasks":[{"id":"x"}]}');
 await other.click("#import-lists .primary");
 await other.getByText("doesn't look like copied lists").waitFor();
 for(const message of ["2 tasks added.","0 tasks added."]){
 await other.fill("#backup",backup);
 await other.click("#import-lists .primary");
 await other.getByText(message).waitFor();
 }
 assert.equal(await other.locator(".task-title").filter({hasText:"Grocery shopping"}).count(),1);
 // Owner controls, using a simulated Supabase client.
 const owner=await open("http://localhost:8000/");
 await owner.click("#groups");
 await owner.getByText("ana@example.com").waitFor();
 assert.equal(await owner.locator("#members img").count(),0);
 owner.once("dialog",d=>d.dismiss());
 await owner.click("#new-code");
 assert.equal(await owner.innerText("#copy-code"),"code-1");
 owner.on("dialog",d=>d.accept());
 await owner.click("#new-code");
 await owner.getByText("code-2",{exact:true}).waitFor();
 await owner.setViewportSize({width:320,height:800});
 assert(await owner.evaluate(()=>document.querySelector("#group-dialog").scrollWidth<=innerWidth));
 if(process.env.SHOT)await owner.screenshot({path:process.env.SHOT});
 await owner.locator("#members button").click();
 await owner.getByText("code-3",{exact:true}).waitFor();
 assert.equal(await owner.locator("#members li").count(),1);
 const member=await open("http://localhost:8000/?member");
 await member.click("#groups");
 await member.getByText("code-1",{exact:true}).waitFor();
 assert.equal(await member.isVisible("#owner-panel"),false);
 assert.equal(await member.isVisible("#delete-list"),false);
 // A member removed while the app was open loses the list on return.
 await member.evaluate(()=>{fake.groups=[];document.querySelector("#group-dialog").close();dispatchEvent(new Event("online"))});
 await member.locator("#notice").filter({hasText:"Choose Manage to create a list"}).waitFor();
 assert.equal(await member.locator("#tasks li").count(),0);
 // Create first, then share, then delete.
 const creator=await open("http://localhost:8000/");
 await creator.click("#groups");
 await creator.fill("#new-group","Trip");
 if(process.env.SHOT_NEW)await creator.screenshot({path:process.env.SHOT_NEW,fullPage:true});
 await creator.press("#new-group","Enter");
 await creator.getByText("Now invite people to Trip").waitFor();
 assert.equal(await creator.isVisible("#create-group"),false);
 assert.equal(await creator.isVisible("#delete-list"),false);
 assert.equal(await creator.innerText("#copy-code"),"code-new");
 if(process.env.SHOT_CREATED)await creator.screenshot({path:process.env.SHOT_CREATED});
 await creator.click("#finish button");
 await creator.click("#groups");
 await creator.getByText("This list: Trip").waitFor();
 assert(await creator.isVisible("#create-group"));
 creator.once("dialog",d=>d.dismiss());
 await creator.click("#delete-list");
 assert.equal(await creator.evaluate(()=>fake.groups.length),2);
 creator.on("dialog",d=>{assert.match(d.message(),/^Delete Trip\?/);d.accept()});
 await creator.evaluate(()=>{window.oldDatabase=true});
 await creator.click("#delete-list");
 await creator.getByText("Deleting needs a database update").waitFor();
 await creator.evaluate(()=>{window.oldDatabase=false});
 await creator.click("#delete-list");
 await creator.getByText("Trip was deleted.").waitFor();
 assert.equal(await creator.inputValue("#group"),"g1");
 const solo=await open("http://localhost:8000/?local");
 solo.on("dialog",d=>d.accept());
 await solo.click("#groups");await solo.click("#delete-list");
 await solo.getByText("Family was deleted.").waitFor();
 await solo.reload();
 assert.equal(await solo.locator("#tasks li").count(),0);
 await solo.click("#groups");await solo.fill("#new-group","Home");await solo.click("#create-group button");
 await solo.fill("#task","Sweep");await solo.click("#add");
 await solo.getByText("Sweep").waitFor();
 // Invitation links: share, copy as a fallback, then join after signing in.
 const inviter=await open("http://localhost:8000/?member");
 await inviter.click("#groups");
 await inviter.evaluate(()=>{navigator.share=async data=>{window.shared=data}});
 await inviter.click("#share-invite");
 const invite=await inviter.evaluate(()=>shared);
 assert.equal(invite.url,"http://localhost:8000/#join=code-1");
 assert.match(invite.text,/"Family"/);
 await inviter.evaluate(()=>{navigator.share=undefined;navigator.clipboard.writeText=async text=>{window.copied=text}});
 await inviter.click("#share-invite");
 await inviter.getByText("Invitation link copied").waitFor();
 assert.match(await inviter.evaluate(()=>copied),/#join=code-1$/);
 if(process.env.SHOT_SHARE)await inviter.screenshot({path:process.env.SHOT_SHARE});
 const guest=await open("http://localhost:8000/?guest#join=code-1");
 await guest.getByText("Sign in with Google to join").waitFor();
 assert.equal(new URL(guest.url()).hash,"");
 await guest.click("#accept");
 await guest.getByText("Join list",{exact:true}).waitFor();
 assert.equal(await guest.locator("#tasks li").count(),0);
 if(process.env.SHOT_JOIN)await guest.screenshot({path:process.env.SHOT_JOIN});
 await guest.click("#accept");
 await guest.getByText("You joined Family.").waitFor();
 await guest.getByText("Shared task").waitFor();
 await guest.evaluate(()=>{location.hash="join=code-1"});
 await guest.getByText("You're already in Family.").waitFor();
 await guest.evaluate(()=>{location.hash="join=old"});
 await guest.click("#accept");
 await guest.getByText("This invitation no longer works").waitFor();
 await guest.click("#join-dialog .close");
 await guest.reload();
 await guest.locator("#notice").filter({hasText:/Connected|Choose Manage/}).waitFor();
 assert.equal(await guest.isVisible("#join-dialog"),false);
 // Shared lists: assign, undo, and refuse to overwrite someone else's change.
 const shared=await open("http://localhost:8000/?member");
 const sharedTask=shared.locator("#tasks .task-text");
 const assign=async name=>{await sharedTask.click();await shared.fill("#assign-name",name);await shared.click("#assign-form .primary")};
 await assign("Ana");
 await shared.getByText("Task assigned to Ana").waitFor();
 assert.equal(await shared.evaluate(()=>fake.tasks[0].assignee),"Ana");
 await shared.click("#undo");
 await shared.getByText("Tap to assign").waitFor();
 await sharedTask.click();
 await shared.evaluate(()=>{fake.tasks[0].assignee="Tom"});
 await shared.fill("#assign-name","Ana");await shared.click("#assign-form .primary");
 await shared.getByText("Someone else changed this task").waitFor();
 assert.equal(await shared.evaluate(()=>fake.tasks[0].assignee),"Tom");
 // Spanish covers the page, new messages and saved preferences.
 const es=await open("http://localhost:8000/?local");
 const missing=await es.evaluate(async()=>{
 const {spanish}=await import("./language.js"),keys=new Set(Object.keys(spanish)),missing=[];
 for(const file of ["app.js","voice.js"]){
 const source=await (await fetch(file)).text();
 for(const [,text] of source.matchAll(/"((?:[^"\\]|\\.)*[a-z][ .…:](?:[^"\\]|\\.)*)"/g))
 if(/^[A-Z]/.test(text)&&text!=="Together Tasks"&&!keys.has(text)&&!/^(Unknown|Invalid (id|text)|Missing)/.test(text))missing.push(text);
 }
 const page=new DOMParser().parseFromString(await (await fetch("index.html")).text(),"text/html");
 const walker=page.createTreeWalker(page.body,NodeFilter.SHOW_TEXT);
 while(walker.nextNode()){const text=walker.currentNode.data.trim();if(/[a-z]/i.test(text)&&!["Together Tasks","English","Español"].includes(text)&&!keys.has(text))missing.push(text)}
 return missing;
 });
 assert.deepEqual(missing,[]);
 await es.selectOption("#language","es-ES");
 await es.getByText("Una lista, todos juntos.").waitFor();
 await es.getByText("1 de 3 completadas").waitFor();
 assert.equal(await es.getAttribute("#task","placeholder"),"¿Qué hay que hacer?");
 await es.reload();
 assert.equal(await es.innerText("#add"),"+ Añadir");
 // One click assigns; a double click completes without opening the dialog.
 await es.fill("#task","Sacar la basura");await es.click("#add");
 const trash=es.locator("li").filter({hasText:"Sacar la basura"});
 await trash.locator(".task-text").click();
 if(process.env.SHOT_ES)await es.locator("#assign-dialog").waitFor().then(()=>es.screenshot({path:process.env.SHOT_ES}));
 await es.fill("#assign-name","Luis");await es.press("#assign-name","Enter");
 await es.getByText("Tarea asignada a Luis").waitFor();
 assert.match(await trash.innerText(),/Luis/);
 await trash.locator(".task-text").dblclick();
 await es.locator("#done-tasks li").filter({hasText:"Sacar la basura"}).waitFor();
 await es.waitForTimeout(400);
 assert.equal(await es.isVisible("#assign-dialog"),false);
 for(const width of [320,390]){
 await es.setViewportSize({width,height:800});
 assert(await es.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 if(process.env.SHOT_HOME)await es.screenshot({path:process.env.SHOT_HOME,fullPage:true});
 // Double tap on a touch screen.
 const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844},serviceWorkers:"block"});
 const touch=await open("http://localhost:8000/?local",context),box=await touch.locator("#tasks .task-text").first().boundingBox();
 for(let i=0;i<2;i++)await touch.touchscreen.tap(box.x+20,box.y+15);
 await touch.getByText("2 of 3 complete").waitFor();
 console.log("Smoke tests passed");
 }finally{await browser.close()}
})();

