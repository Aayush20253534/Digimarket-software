import { expect, test } from "@playwright/test";
import {mkdir,writeFile} from "node:fs/promises";
import path from "node:path";

// Keep basic corner treatment without locking future themes to one pixel value.
const panelRadius=/^(?:[4-9]|1[0-9]|2[0-4])(?:[.][0-9]+)?px$/;

test("public AmplifyWorld homepage and login have no viewport overflow", async ({ page }) => {
  for (const width of [320, 375, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 880 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Every moving part/i })).toBeVisible();
    await expect(page.getByText("AmplifyWorld", { exact: false }).first()).toBeVisible();
    await expect(page.getByTestId("api-health-status")).toBeVisible();
    await expect(page.locator(".aw-feature-card").first()).toHaveCSS("border-radius",panelRadius);
    await expect(page.locator(".aw-button").first()).toHaveCSS("border-radius",panelRadius);
    const homeBounds = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
    expect(homeBounds.scroll, "Home document overflow at " + width).toBeLessThanOrEqual(homeBounds.view + 1);
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await expect(page.getByLabel("Login ID")).toBeVisible();
    await expect(page.locator(".aw-auth-form-panel")).toHaveCSS("border-radius",panelRadius);
    await expect(page.getByLabel("Login ID")).toHaveCSS("border-radius",panelRadius);
    const loginBounds = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
    expect(loginBounds.scroll, "Login document overflow at " + width).toBeLessThanOrEqual(loginBounds.view + 1);
    if(width>=1024){
      const dimensions=await page.evaluate(()=>({
        height:document.documentElement.scrollHeight,viewport:document.documentElement.clientHeight,
      }));
      expect(dimensions.height,"Desktop login should fit one screen at "+width).toBeLessThanOrEqual(dimensions.viewport+1);
    }
  }
});

test("authentication page keeps usable controls and accessible password reveal", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("temporary-password-only");
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});

test("homepage login CTA navigates into existing authentication route", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Enter your workspace" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("compact sign-in keeps complete card and brand in the viewport", async ({page}) => {
  const viewports=[
    {width:1908,height:887},
    {width:1920,height:768},
    {width:1440,height:900},
    {width:1366,height:768},
    {width:1280,height:720},
    {width:390,height:844},
    {width:375,height:667},
  ];
  await page.goto("/login");
  await expect(page.getByRole("heading",{name:"Welcome back"})).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  const out=path.resolve(process.cwd(),"artifacts/ui-v2-phase0/approved");
  await mkdir(out,{recursive:true});
  const captures=[];
  for(const viewport of viewports){
    await page.setViewportSize(viewport);
    await page.evaluate(()=>window.scrollTo(0,0));
    const metrics=await page.evaluate(()=>{
      const bounds=(selector:string)=>{
        const r=document.querySelector(selector)!.getBoundingClientRect();
        return {top:r.top,bottom:r.bottom,width:r.width};
      };
      return {
        documentHeight:document.documentElement.scrollHeight,
        viewportHeight:window.innerHeight,
        documentWidth:document.documentElement.scrollWidth,
        viewportWidth:window.innerWidth,
        brand:bounds(".aw-auth-redesign-brand"),
        card:bounds(".aw-auth-form-panel"),
        note:bounds(".aw-auth-registration-note"),
        field:bounds("#password"),
      };
    });
    const label=viewport.width+"x"+viewport.height;
    expect(metrics.documentHeight,"No vertical scrolling at "+label).toBeLessThanOrEqual(metrics.viewportHeight+1);
    expect(metrics.documentWidth,"No horizontal scrolling at "+label).toBeLessThanOrEqual(metrics.viewportWidth+1);
    expect(metrics.brand.top,"Brand fits at "+label).toBeGreaterThanOrEqual(0);
    expect(metrics.card.top,"Card fits at "+label).toBeGreaterThanOrEqual(0);
    expect(metrics.card.bottom,"Entire card fits at "+label).toBeLessThanOrEqual(metrics.viewportHeight+1);
    expect(metrics.note.bottom,"Registration disclaimer fits at "+label).toBeLessThanOrEqual(metrics.viewportHeight+1);
    expect(metrics.field.bottom-metrics.field.top,"Input remains easy to use at "+label).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole("button",{name:"Sign in",exact:true})).toBeInViewport();
    await page.screenshot({path:path.join(out,"compact-signin-"+label+".png"),animations:"disabled"});
    captures.push({viewport,...metrics});
    console.log("Compact sign-in measured:",label,JSON.stringify(metrics));
  }
  await writeFile(path.join(out,"compact-signin-measurements.json"),JSON.stringify(captures,null,2)+"\n","utf8");
  // When the available area is extremely small (keyboard, zoom or rotation),
  // do not hide content to fake a one-screen layout. Controls stay reachable.
  await page.setViewportSize({width:320,height:420});
  const submit=page.getByRole("button",{name:"Sign in",exact:true});
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport();
  await page.getByText("No public registration.",{exact:false}).scrollIntoViewIfNeeded();
  await expect(page.getByText("No public registration.",{exact:false})).toBeInViewport();
});
