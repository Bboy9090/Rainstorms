// Story Bench end-to-end check on local fake providers (Chromium via Playwright).
// Every request to a host other than the local server is aborted.
//
//   cd frontend && npx expo export --platform web
//   python tests/e2e/storybench/fake_server.py backend 8765 &
//   node tests/e2e/storybench/storybench.e2e.js
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const BASE = process.env.STORYBENCH_BASE || "http://127.0.0.1:8765";
const OUT =
  process.env.STORYBENCH_SHOTS || path.join(os.tmpdir(), "storybench-e2e");
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, info = "") => {
  results.push({ name, ok: !!ok, info });
  console.log((ok ? "PASS " : "FAIL ") + name + (info ? " — " + info : ""));
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
  });
  // Block every host except the local harness server.
  await ctx.route("**/*", (r) =>
    r.request().url().startsWith(BASE) ? r.continue() : r.abort(),
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (n) => {
    const p = `${OUT}/${n}.png`;
    await page.screenshot({ path: p });
    return p;
  };
  const token = async () =>
    page.evaluate(() => {
      for (const k of Object.keys(localStorage)) {
        const v = localStorage.getItem(k);
        if (/token/i.test(k) && v) return v.replace(/^"|"$/g, "");
      }
      return null;
    });
  const apiGet = async (path, tok) =>
    await fetch(BASE + "/api" + path, {
      headers: tok ? { Authorization: "Bearer " + tok } : {},
    });

  // 1. Sign up
  const email = `parent-${Date.now()}@example.test`;
  await page.goto(BASE + "/auth");
  await page.waitForTimeout(1500);
  await page.getByText("Sign Up", { exact: true }).first().click();
  await page.getByPlaceholder("your@email.com").fill(email);
  await page.getByPlaceholder("Enter password").fill("Correct-Horse-9!");
  await page.getByPlaceholder("Confirm password").fill("Correct-Horse-9!");
  await page.getByText("Create Account", { exact: true }).last().click();
  await page.waitForTimeout(2500);
  const tok = await token();
  check("signup issues token", tok, page.url());
  await shot("01-signed-in");

  // 2. Create story (fake LLM)
  await page.goto(BASE + "/idea-lab");
  await page.waitForTimeout(2000);
  await page
    .getByPlaceholder(/brave little robot/)
    .fill("A shy firefly who lights the way home for a lost turtle.");
  await page.getByText("Generate Blueprint", { exact: true }).last().click();
  await page.waitForURL(/blueprint/, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
  check(
    "story created → blueprint screen",
    /blueprint/.test(page.url()),
    page.url(),
  );
  await shot("02-blueprint");
  const projects = await (await apiGet("/projects", tok)).json();
  const project = projects[0];
  check(
    "project persisted for owner",
    project && project.id,
    JSON.stringify(projects.map((p) => p.id)),
  );
  const pages0 = await (
    await apiGet(`/projects/${project.id}/pages`, tok)
  ).json();
  check("pages created", pages0.length > 0, `${pages0.length} pages`);

  // 3. Edit page text
  await page.goto(BASE + "/page-builder");
  await page.waitForTimeout(2500);
  const editor = page.getByPlaceholder(/Click 'Generate' to create page text/);
  await editor.fill(
    "EDIT-ONLINE: The firefly blinked twice and the turtle smiled.",
  );
  await page.waitForTimeout(4000);
  await shot("03-edited");
  let pages = await (await apiGet(`/projects/${project.id}/pages`, tok)).json();
  check(
    "online edit saved to backend",
    pages.some((p) => (p.page_text || "").includes("EDIT-ONLINE")),
  );

  // 4. Offline edit → recovery
  await ctx.setOffline(true);
  await editor.fill(
    "EDIT-OFFLINE: Even in the dark, the firefly kept glowing.",
  );
  await page.waitForTimeout(4000);
  await shot("04-offline-edit");
  const pending = await page.evaluate(() =>
    localStorage.getItem("rainstorms_pending_saves"),
  );
  check(
    "offline edit queued locally",
    pending && pending.includes("EDIT-OFFLINE"),
  );
  pages = await (await apiGet(`/projects/${project.id}/pages`, tok)).json();
  check(
    "offline edit not yet on server",
    !pages.some((p) => (p.page_text || "").includes("EDIT-OFFLINE")),
  );
  await ctx.setOffline(false);
  await page.reload();
  await page.waitForTimeout(8000);
  pages = await (await apiGet(`/projects/${project.id}/pages`, tok)).json();
  check(
    "offline edit recovered after reconnect + reload",
    pages.some((p) => (p.page_text || "").includes("EDIT-OFFLINE")),
  );
  await shot("05-recovered");

  // 5. Exports
  const pdf = await apiGet(`/projects/${project.id}/export/story-pdf`, tok);
  const pdfBuf = Buffer.from(await pdf.arrayBuffer());
  fs.writeFileSync(OUT + "/story.pdf", pdfBuf);
  check(
    "story PDF export",
    pdf.status === 200 && pdfBuf.slice(0, 4).toString() === "%PDF",
    `${pdf.status} ${pdfBuf.length}B`,
  );
  const zip = await apiGet(
    `/projects/${project.id}/publishing-center/export/kdp`,
    tok,
  );
  const zipBuf = Buffer.from(await zip.arrayBuffer());
  fs.writeFileSync(OUT + "/kdp-export.bin", zipBuf);
  check(
    "publishing (ebook) export",
    zip.status === 200 && zipBuf.length > 100,
    `${zip.status} ${zip.headers.get("content-type")} ${zipBuf.length}B`,
  );
  await page.goto(BASE + "/export");
  await page.waitForTimeout(2000);
  await shot("06-export-screen");
  // Negative: another account cannot export this story
  const other = await (
    await fetch(BASE + "/api/auth/demo", { method: "POST" })
  ).json();
  const stolen = await apiGet(
    `/projects/${project.id}/export/story-pdf`,
    other.token,
  );
  check(
    "NEG other user cannot export story",
    stolen.status === 404,
    String(stolen.status),
  );
  const anon = await apiGet(`/projects/${project.id}/export/json`);
  check(
    "NEG anonymous cannot export story",
    anon.status === 401,
    String(anon.status),
  );

  // 6. Child-safety: blocked lore stays blocked
  const ids = await (
    await fetch(BASE + "/__fake/seed_pool", { method: "POST" })
  ).json();
  for (const [name, id] of Object.entries(ids)) {
    if (!name.startsWith("BLOCKED")) continue;
    const r = await fetch(BASE + `/api/lore-pool/${id}/flag`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + other.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ flag_suspected_copying: false }),
    });
    check(
      `NEG unflag "${name}" refused`,
      r.status === 403 || r.status === 404,
      String(r.status),
    );
    const g = await fetch(BASE + `/api/shared-lore-pool/${id}`);
    check(`NEG "${name}" not readable`, g.status === 403, String(g.status));
  }
  await page.goto(BASE + "/lore-pool");
  await page.waitForTimeout(3000);
  const body = await page.innerText("body");
  check("lore pool UI hides blocked entries", !body.includes("BLOCKED"));
  await shot("07-lore-pool");
  page.on("dialog", (d) => d.accept());
  await page.getByText("Flag", { exact: true }).first().click();
  await page.waitForTimeout(2000);
  const after = await (await fetch(BASE + "/api/shared-lore-pool")).json();
  check(
    "UI report (Flag) withdraws entry from pool",
    after.length === 0,
    `${after.length} left`,
  );
  const safeId = ids["Safe Lantern Fox"];
  const relist = await fetch(BASE + `/api/lore-pool/${safeId}/flag`, {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + other.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ flag_suspected_copying: false }),
  });
  check(
    "NEG reported entry cannot be un-reported",
    relist.status === 403,
    String(relist.status),
  );
  await page.reload();
  await page.waitForTimeout(2500);
  await shot("08-lore-pool-after-report");

  const calls = await (await fetch(BASE + "/__fake/llm_calls")).json();
  check("only fake LLM used", calls.count > 0, `${calls.count} fake calls`);
  check(
    "no uncaught page errors",
    errors.length === 0,
    errors.slice(0, 3).join(" | "),
  );
  fs.writeFileSync(OUT + "/results.json", JSON.stringify(results, null, 2));
  await browser.close();
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
