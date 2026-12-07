// Bobby's Story Bench Studio check on the built web app (Chromium via Playwright).
// Every request except to the local harness server is aborted.
//
//   node tests/e2e/storybench/studio.e2e.js
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");

const BASE = process.env.STORYBENCH_BASE || "http://127.0.0.1:8765";
const OUT =
  process.env.STORYBENCH_SHOTS || path.join(os.tmpdir(), "storybench-studio");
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
  await ctx.route("**/*", (r) =>
    r.request().url().startsWith(BASE) ? r.continue() : r.abort(),
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });
  const stat = (id) => page.getByTestId(id).innerText();
  const editor = page.getByTestId("manuscript-editor");

  // 1. Opens straight into the split-screen editor with the sample loaded.
  await page.goto(BASE + "/");
  await page.waitForTimeout(2500);
  check("root opens the Studio editor", await editor.isVisible());
  const initial = await editor.inputValue();
  check(
    "sample manuscript pre-loaded",
    initial.startsWith("# Pip and the Lantern"),
  );
  check(
    "sample passive count is 2",
    (await stat("stat-passive")).startsWith("2 "),
    await stat("stat-passive"),
  );
  check(
    "sample reading level shown",
    (await page.getByTestId("reading-level").innerText()).includes(
      "Early reader",
    ),
  );
  await shot("studio-01-sample");

  // 2. Editing re-runs analysis and saves on this device.
  await editor.fill("# Cake Day\n\nThe cake was eaten by Pip. Pip ate it all.");
  await page.waitForTimeout(300);
  check(
    "analysis updates on edit: passive 1",
    (await stat("stat-passive")).startsWith("1 "),
    await stat("stat-passive"),
  );
  check(
    "analysis updates on edit: words",
    (await stat("stat-words")) === "10",
    await stat("stat-words"),
  );
  await page.waitForTimeout(1500);
  check(
    "edit saved on this device",
    (await page.getByTestId("save-state").innerText()).includes("Saved"),
  );
  await shot("studio-02-edited");

  // 3. Reload keeps the manuscript.
  await page.reload();
  await page.waitForTimeout(2500);
  check(
    "manuscript survives reload",
    (await editor.inputValue()).startsWith("# Cake Day"),
  );

  // 4. Exports download real files.
  const dl = async (fmt) => {
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }),
      page.getByTestId(`export-${fmt}`).click(),
    ]);
    const file = `${OUT}/cake-day.${fmt}`;
    await download.saveAs(file);
    return { name: download.suggestedFilename(), bytes: fs.readFileSync(file) };
  };
  const md = await dl("md");
  check("md export: filename", md.name === "cake-day.md", md.name);
  check(
    "md export: content",
    md.bytes.toString("utf8").startsWith("# Cake Day") &&
      md.bytes.toString("utf8").includes("Pip ate it all."),
  );
  const docx = await dl("docx");
  check("docx export: filename", docx.name === "cake-day.docx", docx.name);
  check(
    "docx export: is a zip with document.xml",
    docx.bytes.subarray(0, 2).toString() === "PK" &&
      docx.bytes.includes(Buffer.from("word/document.xml")),
  );
  const pdf = await dl("pdf");
  check("pdf export: filename", pdf.name === "cake-day.pdf", pdf.name);
  check(
    "pdf export: valid PDF header and EOF",
    pdf.bytes.subarray(0, 5).toString() === "%PDF-" &&
      pdf.bytes.toString("latin1").trimEnd().endsWith("%%EOF"),
  );
  await shot("studio-03-exported");

  // 5. Negative: an empty manuscript reports zero, not invented numbers.
  await editor.fill("");
  await page.waitForTimeout(300);
  check("empty manuscript: zero words", (await stat("stat-words")) === "0");
  check(
    "empty manuscript: no findings shown",
    await page.getByTestId("no-findings").isVisible(),
  );
  check(
    "empty manuscript: reading level is a dash",
    (await page.getByTestId("reading-level").innerText()).startsWith("—"),
  );

  // 6. Home draft card reflects the saved manuscript, not a canned title.
  await editor.fill("# Cake Day\n\nThe cake was eaten by Pip.");
  await page.waitForTimeout(1200);
  await page.goto(BASE + "/home");
  await page.waitForTimeout(2500);
  check(
    "home draft shows saved title",
    (await page.getByTestId("home-draft-title").innerText()) === "Cake Day",
  );
  check(
    'canned "Captain Blanket" card is gone',
    !(await page.innerText("body")).includes("Captain Blanket"),
  );
  await shot("studio-04-home");

  check(
    "no uncaught page errors",
    errors.length === 0,
    errors.slice(0, 3).join(" | "),
  );
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
  await browser.close();
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
