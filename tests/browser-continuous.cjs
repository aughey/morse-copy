const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      window.tones = [];
      let batch = 0, pending = false;
      window.microphoneRequests = 0;
      navigator.mediaDevices.getUserMedia = async () => {
        microphoneRequests++;
        throw new Error("Continuous practice must not request a microphone");
      };
      const create = AudioContext.prototype.createOscillator;
      AudioContext.prototype.createOscillator = function () {
        const oscillator = create.call(this);
        if (!pending) {
          batch++;
          pending = true;
          queueMicrotask(() => { pending = false; });
        }
        const tone = { batch };
        const start = oscillator.start.bind(oscillator);
        const stop = oscillator.stop.bind(oscillator);
        oscillator.start = when => {
          tone.start = when;
          tones.push(tone);
          return start(when);
        };
        oscillator.stop = when => {
          if (when !== undefined) tone.end = when;
          return stop(when);
        };
        return oscillator;
      };
    });
    let wordRequests = 0;
    page.on("request", request => {
      if (request.url().endsWith("/words.json")) wordRequests++;
    });
    await page.goto(process.argv[2] || "http://localhost:8000/");
    await page.getByRole("button", { name: "Set up practice" }).click();
    await page.locator("#format").evaluate(select => select.closest("details").open = true);
    await page.locator("#format").selectOption("practice-1-1");
    await page.locator("#includeInternational").selectOption("no");
    await page.locator("#speed").fill("40");
    await page.locator("#spacing").fill("40");
    // Leave voice selected: this mode still needs no speech model or microphone.
    await page.locator("#startCalls").click();
    await page.getByText("Listen and copy the call signs.", { exact: true }).waitFor();
    assert.equal(await page.locator("#modeBadge").textContent(), "RANDOM CALL SIGNS");
    for (const id of ["call", "answerForm", "replay", "reveal", "startWords"]) {
      assert.equal(await page.locator("#" + id).isVisible(), false);
    }
    // Each prompt is scheduled as a batch. Wait for at least three batches.
    await page.waitForFunction(() => tones.at(-1)?.batch >= 3);
    const tones = await page.evaluate(() => window.tones);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const patterns = ".- -... -.-. -.. . ..-. --. .... .. .--- -.- .-.. -- -. --- .--. --.- .-. ... - ..- ...- .-- -..- -.-- --.. ----- .---- ..--- ...-- ....- ..... -.... --... ---.. ----.".split(" ");
    const decode = Object.fromEntries(patterns.map((pattern, i) => [pattern, alphabet[i]]));
    let calls = [], letters = [], marks = "";
    for (let i = 0; i < tones.length; i++) {
      if (i > 0) {
        const gap = tones[i].start - tones[i - 1].end;
        const newCall = tones[i].batch !== tones[i - 1].batch;
        if (newCall || gap > 0.05) {
          letters.push(decode[marks]);
          marks = "";
        }
        if (newCall) {
          calls.push(letters.join(""));
          letters = [];
        }
      }
      marks += tones[i].end - tones[i].start - 0.02 > 0.06 ? "-" : ".";
    }
    letters.push(decode[marks]);
    calls.push(letters.join(""));
    for (const call of calls) assert.match(call, /^[AKNW][0-9][A-Z]$/);
    for (let i = 1; i < calls.length; i++) assert.notEqual(calls[i], calls[i - 1]);
    assert.equal(wordRequests, 0);
    assert.equal(await page.evaluate(() => microphoneRequests), 0);
    assert.equal(await page.locator("#correct").textContent(), "0");
    assert.equal(await page.locator("#accuracy").textContent(), "—");
    await page.locator("#pause").click();
    const count = await page.evaluate(() => tones.length);
    const elapsed = await page.locator("#elapsed").textContent();
    await page.waitForTimeout(2500);
    assert.equal(await page.evaluate(() => tones.length), count);
    assert.equal(await page.locator("#elapsed").textContent(), elapsed);
    await page.locator("#startCalls").click();
    await page.waitForFunction(count => tones.length > count, count);
    await page.locator("#pause").click();
    assert.deepEqual(errors, []);
    console.log("Continuous calls: generated audio, format, unique consecutive calls, no microphone/word fetch, unchanged scores, cancellation, timer, and restart passed.");
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
