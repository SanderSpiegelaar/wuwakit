import {test, expect} from "./fixtures";
import {setup,publishBundle} from "./account-backend";
import {parity_bundle} from "./wasm";
import {api} from "../../../convex/_generated/api";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with { type: "json" };
const dir = "/Users/s.spiegelaar/.t3/projects/wuwakit/.audit/app-design/result";
const sizes = [[1440,920],[1280,720],[1101,800],[1024,768],[768,1024],[720,460],[390,844],[320,640]];
for (const name of ["devices","squads","builds","echoes","account","delete-account","convene","import"]) {
 test("audit " + name,async({page,context,baseURL})=>{
  const {user}=await setup(context,baseURL);
  await publishBundle(user,page,"https://assets.example/audit.json",parity_bundle(),"4.0.0-1");
  if(name==="devices") await user.action(api.devices.pair,{deviceName:"Office PC"});
  const src = ["squads","builds","echoes"].includes(name);
  if(src) await page.route("**/api/auth/get-session*",route=>route.fulfill({json:null}));
  await page.goto(["convene","squads","import"].includes(name)?"/app/"+name:"/"+name);
  await expect(page.getByText("Game data · Patch")).toBeVisible();
  if(src) await page.getByLabel("Import fixture").setInputFiles({
    name:"account.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({...account,weapons:account.weapons.map((w,i)=>({...w,equippedBy:account.resonators[i]?.resonatorId})),echoes:account.echoes.map((e,i)=>({...e,equippedBy:i===0?1204:null,equippedSlot:i===0?1:undefined}))}))
  });
  if(name==="squads"){
    await page.getByLabel("Move Augusta to").press("s");
    await page.getByLabel("Move Mortefi to").selectOption("1");
    await expect(page.getByLabel("Move Mortefi to")).toBeFocused();
  }
  if(name==="builds"){
    await page.getByRole("combobox",{name:"Resonator"}).selectOption("1306");
    await expect(page.getByText("Their build will change.")).toBeVisible();
  }
  if(name==="echoes")await expect(page.getByRole("table",{name:"Echoes"})).toBeVisible();
  if(name==="devices")await expect(page.getByText("Office PC · Never used")).toBeVisible();
  await expect(page.locator("main h1")).toHaveCount(1);
  await page.evaluate(()=>document.fonts.ready);
  for(const expanded of [false,true]){
    if (expanded) {
      await page.locator("main details").evaluateAll(nodes=>nodes.forEach(n=>n.open=true));
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
    }
    for (const [width,height] of sizes){
      await page.setViewportSize({width,height});
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
      expect.soft(overflow,name+" "+width+" "+expanded).toBeLessThanOrEqual(0);
      if(["devices","squads","builds"].includes(name) && !expanded && (width===1440 || width===390)){
        await page.screenshot({path:dir+"/w2-"+name+"-"+(width===1440?"desktop":"mobile")+".png",fullPage:true});
      }
    }
  }
 });
}
