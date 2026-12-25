const {chromium}=require("playwright"), assert=require("node:assert/strict");
const fakeSupabase=`
const me=location.search==="?member"?"u2":"u1";
const fake=window.fake={groups:[{id:"g1",name:"Family",invite_code:"code-1",created_by:"u1"}],
 tasks:[{id:"t1",group_id:"g1",title:"Shared task",assignee:"",done:false,created_at:"2026-01-01T00:00:00Z"}],
 members:[{user_id:"u1",name:"Owner",email:"owner@example.com",is_owner:true},{user_id:"u2",name:"<img>Ana",email:"ana@example.com",is_owner:false}]};
let code=1;
const query=data=>{const q={select:()=>q,eq:()=>q,is:()=>q,order:async()=>({data,error:null})};return q};
export const createClient=()=>({
 auth:{onAuthStateChange:f=>setTimeout(()=>f("INITIAL_SESSION",{user:{id:me}}),0)},
 from:name=>query(structuredClone(fake[name])),
 rpc:async(name,args)=>{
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
 const open=async url=>{
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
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
 // A member removed while the app was open loses the list on return.
 await member.evaluate(()=>{fake.groups=[];document.querySelector("#group-dialog").close();dispatchEvent(new Event("online"))});
 await member.locator("#notice").filter({hasText:"Choose Manage to create a list"}).waitFor();
 assert.equal(await member.locator("#tasks li").count(),0);
 console.log("Smoke tests passed");
 }finally{await browser.close()}
})();

