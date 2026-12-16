const { JSDOM } = require("../frontend/node_modules/jsdom");
const { readFileSync } = require("node:fs");
const assert = require("node:assert/strict");
const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
const raw = readFileSync(
  require("node:path").join(__dirname, "dashboard.html"),
  "utf8",
).replace("/*REPORT*/ null", () =>
  JSON.stringify(data).replaceAll("<", "\\u003c"),
);
const dom = new JSDOM(raw, { runScripts: "dangerously" });
const doc = dom.window.document;
const $ = (id) => doc.getElementById(id);
assert.equal($("overview").children.length, 5);
assert.equal($("dots").children.length, 100);
$("cohort").value = "schedule";
$("cohort").onchange();
assert.equal($("dots").children.length, 20);
$("dots").lastChild.click();
assert.match($("detail").textContent, /schedule-20/);
$("cohort").value = "";
$("filter").value = "claims";
$("filter").onchange();
assert.equal(
  $("dots").children.length,
  data.dialogs.filter((d) => d.turns.some((t) => t.claims)).length,
);
$("filter").value = "human";
$("filter").onchange();
assert.equal(
  $("dots").children.length,
  data.dialogs.filter((d) => d.turns.some((t) => t.ratings)).length,
);
$("filter").value = "all";
$("filter").onchange();
$("dots").firstChild.click();
const rating = doc.querySelector("#detail select");
rating.value = "4";
rating.onchange();
assert.match($("status").textContent, /1 คะแนน/);
$("dots").lastChild.click();
$("dots").firstChild.click();
assert.equal(doc.querySelector("#detail select").value, "4");
assert.ok(doc.querySelector("#detail details"));
console.log("Dashboard interactions passed");
