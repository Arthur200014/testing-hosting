import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.TAS_SA08_PLAYWRIGHT_MODULE);
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const origin = new URL(input.origin);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: process.env.TAS_SA08_CHROMIUM,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

try {
  const cases = [
    { role: "teacher", bearer: input.teacherBearer },
    { role: "student", bearer: input.studentBearer },
  ];
  for (const actor of cases) {
    actor.context = await browser.newContext();
    await actor.context.route("**/*", route => new URL(route.request().url()).origin === origin.origin
      ? route.continue() : route.abort());
    actor.page = await actor.context.newPage();
    const startup = await actor.page.goto(new URL("/health/live", origin).href, { waitUntil: "domcontentloaded" });
    assert.equal(startup?.status(), 200);
    assert.equal(new URL(actor.page.url()).origin, origin.origin);
  }
  const [teacher, student] = cases;
  assert.notEqual(teacher.context, student.context);

  async function post(actor, path, body, expected) {
    // All requests run inside the Chromium document from the same origin.
    const response = await actor.page.evaluate(async ({ path, bearer, body }) => {
      const result = await fetch(path, {
        method: "POST",
        headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body),
      });
      const type = result.headers.get("content-type") ?? "";
      return { status: result.status, cache: result.headers.get("cache-control"),
        json: type.includes("application/json") ? await result.json() : null };
    }, { path, bearer: actor.bearer, body });
    assert.equal(response.status, expected, `${actor.role} ${path}`);
    assert.equal(response.cache, "no-store", `${actor.role} response cache policy`);
    return response.json;
  }

  const prefix = "/__test/sa08";
  const request = { expectedGeneration: 1 };
  const board = actor => post(actor, `/api/v1/${actor.role}/board-prototype/lessons/${input.lesson}/permit`, null, 200);
  const oldTeacherBoard = await board(teacher);
  const oldStudentBoard = await board(student);
  const call = await post(teacher, `${prefix}/teacher/lessons/${input.lesson}/sessions`,
    { idempotencyKey: "sa08-browser-fixture" }, 200);
  if (!call?.id || call.lessonBoardRoomKey !== oldTeacherBoard.board || call.lessonBoardRoomKey !== oldStudentBoard.board) {
    throw new Error("Call does not refer to the current lesson board.");
  }

  const path = (actor, operation) => `${prefix}/${actor.role}/sessions/${call.id}/${operation}`;
  const teacherJoin = await post(teacher, path(teacher, "join"), request, 200);
  const studentJoin = await post(student, path(student, "join"), request, 200);
  if (!teacherJoin?.token || !studentJoin?.token || teacherJoin.token === studentJoin.token) {
    throw new Error("Teacher and pupil did not receive distinct scoped credentials.");
  }

  await post(teacher, path(teacher, `participants/${input.studentMemberId}/revoke`), request, 204);
  await post(student, path(student, "join"), request, 404);
  await post(teacher, path(teacher, "end"), request, 200);
  await post(teacher, path(teacher, "join"), request, 409);

  function assertSameBoard(before, after) {
    // Never print board permit material, scene keys or credentials.
    if (!before?.sceneKey || before.board !== after?.board || before.sceneKey !== after?.sceneKey) {
      throw new Error("Call operations changed an existing lesson board permit.");
    }
  }
  assertSameBoard(oldTeacherBoard, await board(teacher));
  assertSameBoard(oldStudentBoard, await board(student));
  process.stdout.write(JSON.stringify({ result: "PASS", browser: browser.version(), contexts: 2 }));
} finally {
  await browser.close();
}
