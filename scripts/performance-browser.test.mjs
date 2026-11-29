// Uses the environment's Chromium and Node's built-in CDP/WebSocket support.
// PDF output is ignored by Git and publishing. Temporary fixtures are removed.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const ids = [];
const base = "http://localhost:80";
const output = "generated-artifacts/print-verification";
const profile = `/tmp/ada-print-test-${process.pid}`;
const port = 9338;
const auth = await createDevelopmentAccessSession();
let browser, socket;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function api(path, method = "GET", body) {
  const r = await fetch(base + "/api" + path, { method, headers: { "Content-Type": "application/json", ...auth.headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return r.status === 204 ? null : r.json();
}
let serial = 0;
const pending = new Map();
const browserErrors = [];
const dataRequests = [];
function cdp(method, params = {}) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
}
async function waitFor(expression) {
  for (let n = 0; n < 150; n++) {
    if (await evaluate(expression)) return;
    await pause(100);
  }
  throw new Error("Timed out: " + expression);
}
async function navigate(path, ready) {
  await cdp("Page.navigate", { url: base + path });
  await waitFor(`location.pathname === ${JSON.stringify(path.split("?")[0])} && ${ready}`);
  await evaluate("document.fonts.ready.then(() => true)");
}
async function pdf(name) {
  await cdp("Emulation.setEmulatedMedia", { media: "print" });
  await pause(150);
  const result = await cdp("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false });
  const path = `${output}/${name}.pdf`;
  await writeFile(path, Buffer.from(result.data, "base64"));
  await cdp("Emulation.setEmulatedMedia", { media: "screen" });
  // Read in content order: layout mode interleaves adjacent wrapped table headers.
  return execFileSync("pdftotext", ["-raw", path, "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
}

try {
  await mkdir(output, { recursive: true });
  const roster = await api("/employees");
  const today = (await api("/report")).today;
  const names = [];
  // Include 28 long names so the chart and table must continue across pages.
  for (let i = 1; i <= 28; i++) {
    const name = `PRINT CHECK ${String(i).padStart(2, "0")} Extended Employee Full Name`;
    const emp = await api("/employees", "POST", { name, shift: ["morning", "evening", "night"][i % 3] });
    ids.push(emp.id);
    names.push(name);
    const input = { employeeId: emp.id, tasks: 3, tickets: 9, quality: 4, communication: 4, teamwork: 4, initiative: 4, problemSolving: 4, timeManagement: 4, compliance: 4, achievement: 4 };
    await api("/evaluations", "POST", input);
    await pool.query(
      `INSERT INTO evaluations(employee_id,date,tasks,tickets,quality,communication,teamwork,initiative,problem_solving,time_management,compliance,achievement,score)
       VALUES($1,'2002-03-04',3,9,4,4,4,4,4,4,4,4,80)`, [emp.id]);
  }
  await pool.query(
    `INSERT INTO evaluations(employee_id,date,tasks,tickets,quality,communication,teamwork,initiative,problem_solving,time_management,compliance,achievement,score)
     VALUES($1,'2002-03-05',3,9,4,4,4,4,4,4,4,4,80)`, [ids[0]]);
  browser = spawn("chromium", ["--headless", "--no-sandbox", "--disable-dev-shm-usage", "--no-proxy-server", "--remote-allow-origins=*", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 100; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = targets.find(t => t.type === "page");
      if (target) break;
    } catch {}
    await pause(100);
  }
  assert.ok(target, "Chromium started");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  socket.addEventListener("message", ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === "Runtime.exceptionThrown") browserErrors.push(m.params.exceptionDetails.text);
    if (m.method === "Network.requestWillBeSent" && /\/api\/(report|statistics)(\?|\/|$)/.test(m.params.request.url)) dataRequests.push(m.params.request.url);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
    }
  });
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate("/", "window.Clerk?.loaded === true");
  const ticket = await auth.browserTicket();
  await evaluate(`(async () => {
    const attempt = await window.Clerk.client.signIn.create({strategy:'ticket',ticket:${JSON.stringify(ticket)}});
    await window.Clerk.setActive({session:attempt.createdSessionId});
    return true;
  })()`);
  await navigate("/report", `document.querySelectorAll('[data-testid="chart-report"] .hbar-row').length >= ${ids.length}`);
  assert.equal(await evaluate("document.documentElement.lang"), "en");
  assert.equal(await evaluate("document.documentElement.dir"), "ltr");
  const chartNames = await evaluate(`Array.from(document.querySelectorAll('[data-testid="chart-report"] .hbar-row .font-medium')).map(n=>n.textContent)`);
  names.forEach(n => assert.ok(chartNames.includes(n), "Full employee name on chart"));
  const pdfReport = await pdf("monthly-report");
  for (const name of names) {
    assert.ok(pdfReport.includes(name), `Printed name: ${name}`);
    const uniquePrefix = name.slice(0, 14);
    assert.ok(pdfReport.split(uniquePrefix).length >= 3, `Employee printed in both chart and table: ${name}`);
  }
  for (const column of ["Employee", "Tickets", "Quality", "Communication", "Teamwork", "Initiative", "Problem solving", "Time mgmt.", "Compliance", "Goals", "Overall"]) {
    assert.ok(pdfReport.toLowerCase().replace(/\s+/g, "").includes(column.toLowerCase().replace(/\s+/g, "")), `Printed column: ${column}`);
  }
  assert.ok(!pdfReport.includes("Today's evaluation"), "Entry sidebar hidden when printing");

  dataRequests.length = 0;
  await navigate("/history?month=2002-03&date=2002-03-04", `document.querySelectorAll('[data-testid^="row-evaluation-"]').length === ${ids.length}`);
  await waitFor(`document.querySelector('[data-testid="select-archive-day"] option[value="2002-03-05"]') !== null`);
  assert.ok(dataRequests.some(url => new URL(url).pathname === "/api/report/dates"), "Day dropdown uses lightweight metadata");
  const details = dataRequests.filter(url => new URL(url).pathname === "/api/report");
  assert.ok(details.length > 0);
  assert.ok(details.every(url => new URL(url).searchParams.get("date") === "2002-03-04"), "Day-scoped opening never downloads full-month details");
  await evaluate(`(() => { const select = document.querySelector('[data-testid="select-archive-day"]'); select.value = '2002-03-05'; select.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  await waitFor(`document.querySelectorAll('[data-testid^="row-evaluation-"]').length === 1`);
  const dailyArchive = await pdf("archive-day");
  assert.ok(dailyArchive.includes("2002-03-05"));
  assert.ok(!dailyArchive.includes("2002-03-04"), "Selected-day print excludes other days");
  assert.ok(await evaluate(`!!document.querySelector('[data-testid="select-archive-day"] option[value="2002-03-04"]')`), "Switching days retains all metadata options");
  await evaluate(`(() => { const select = document.querySelector('[data-testid="select-archive-day"]'); select.value = 'all'; select.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  await waitFor(`document.querySelectorAll('[data-testid^="row-evaluation-"]').length === ${ids.length + 1}`);
  assert.ok(dataRequests.some(url => new URL(url).pathname === "/api/report" && !new URL(url).searchParams.has("date")), "All days explicitly fetches monthly details");
  assert.ok(await evaluate(`!!document.querySelector('[data-testid="status-read-only"]')`));
  assert.equal(await evaluate(`document.querySelectorAll('[data-testid^="button-edit-evaluation"],[data-testid^="button-delete-evaluation"]').length`), 0);
  const archive = await pdf("archive");
  names.forEach(n => assert.ok(archive.includes(n), `Archive printed name: ${n}`));
  assert.ok(archive.includes("March 2002") || archive.includes("Mar 2002"));
  assert.ok(archive.includes("Last updated"));

  dataRequests.length = 0;
  await navigate("/statistics", `!!document.querySelector('[data-testid="button-range-all"]')`);
  await waitFor(`document.querySelector('[data-testid="table-statistics"], [data-testid="status-empty"]') !== null`);
  assert.ok(dataRequests.some(url => new URL(url).searchParams.get("range") === "12"), "Statistics default request is bounded");
  await evaluate(`document.querySelector('[data-testid="button-range-6"]').click()`);
  await waitFor(`document.querySelector('[data-testid="table-statistics"], [data-testid="status-empty"]') !== null`);
  assert.ok(dataRequests.some(url => new URL(url).searchParams.get("range") === "6"), "Six-month control changes the server query");
  await evaluate(`document.querySelector('[data-testid="button-range-all"]').click()`);
  await waitFor(`!!document.querySelector('[data-testid="row-month-2002-03"]')`);
  assert.ok(dataRequests.some(url => new URL(url).searchParams.get("range") === "all"), "All-history statistics requires explicit selection");
  assert.ok(await evaluate(`document.body.innerText.includes('80.00')`), "Statistics display actual past data");
  const stats = await pdf("statistics");
  assert.ok(stats.includes("March 2002"));
  await evaluate(`document.querySelector('[data-testid="link-report-2002-03"]').click()`);
  await waitFor(`document.querySelector('[data-testid="text-title"]')?.textContent.includes('March 2002')`);

  await navigate("/employees", `document.querySelectorAll('[data-testid^="row-employee-"]').length >= ${ids.length}`);
  // Validate screen layout at phone width too; wide tables scroll inside their container.
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await pause(200);
  assert.ok(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "Employee page has no horizontal page overflow on mobile");
  await navigate("/report", `document.querySelectorAll('[data-testid="chart-report"] .hbar-row').length >= ${ids.length}`);
  assert.ok(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "Report fits mobile");
  assert.deepEqual(browserErrors, [], "No browser runtime errors");
  console.log(`PASS: English/LTR, ${ids.length} full chart names, multi-page PDF chart + every table column, read-only archive PDF, past statistics, report links and mobile layouts. Original roster: ${roster.length} employees.`);
} finally {
  socket?.close();
  browser?.kill("SIGTERM");
  if (ids.length) await pool.query("DELETE FROM employees WHERE id = ANY($1::int[])", [ids]);
  await pool.end();
  await auth.cleanup();
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
