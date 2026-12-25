const {chromium}=require("playwright"), assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true});
 try{
 const p=await browser.newPage({viewport:{width:390,height:844}});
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
 console.log("Smoke tests passed");
 }finally{await browser.close()}
})();

