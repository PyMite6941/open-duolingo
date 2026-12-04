'use strict';
// Runs learner code in the browser, never on the server. Each language runs in a Web Worker, so code
// can't touch the page, and a stuck program is stopped by terminating the worker.
//   Runners.available(lang)  -> true when this language can run here
//   Runners.run(lang, code, { tests, timeoutMs }) -> { ran, passed, stdout, error }
// Heavy runtimes are downloaded the first time they are used, then cached by the browser.
(function () {
  const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';

  const WORKERS = {
    javascript: `
      self.onmessage = e => {
        const out = [];
        const fmt = v => typeof v === 'string' ? v : (() => { try { return JSON.stringify(v); } catch { return String(v); } })();
        const log = (...a) => out.push(a.map(fmt).join(' '));
        self.console = { log, info: log, warn: log, error: log };
        try {
          new Function(e.data.code + '\\n;\\n' + (e.data.tests || ''))();
          self.postMessage({ ok: true, stdout: out.join('\\n') });
        } catch (err) {
          self.postMessage({ ok: false, stdout: out.join('\\n'), error: (err && err.name ? err.name + ': ' : '') + (err && err.message || String(err)) });
        }
      };`,
    python: `
      importScripts('${PYODIDE}pyodide.js');
      const ready = loadPyodide({ indexURL: '${PYODIDE}' });
      self.onmessage = async e => {
        const py = await ready;
        const out = [];
        py.setStdout({ batched: s => out.push(s) });
        py.setStderr({ batched: s => out.push(s) });
        const globals = py.runPython("dict(__name__='__main__')"); // fresh namespace per run
        try {
          await py.runPythonAsync(e.data.code + '\\n' + (e.data.tests || ''), { globals });
          self.postMessage({ ok: true, stdout: out.join('\\n') });
        } catch (err) {
          const msg = String(err.message || err).trim().split('\\n');
          self.postMessage({ ok: false, stdout: out.join('\\n'), error: msg.slice(-1)[0] || 'Error' });
        } finally {
          globals.destroy();
        }
      };`,
  };

  const pool = {};
  function worker(lang) {
    if (!pool[lang]) pool[lang] = new Worker(URL.createObjectURL(new Blob([WORKERS[lang]], { type: 'text/javascript' })));
    return pool[lang];
  }

  function available(lang) {
    return !!WORKERS[lang];
  }

  function run(lang, code, { tests = '', timeoutMs } = {}) {
    if (!available(lang)) return Promise.resolve({ ran: false, error: 'This language cannot run in the browser yet.' });
    const w = worker(lang);
    // The first Python run downloads the runtime (~10 MB), so it gets a longer limit.
    const limit = timeoutMs || (lang === 'python' && !pool.pythonWarm ? 90000 : 5000);
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        w.terminate();
        delete pool[lang];
        delete pool.pythonWarm;
        resolve({ ran: true, passed: false, stdout: '', error: `Stopped after ${limit / 1000} s — is there a loop that never ends?` });
      }, limit);
      w.onmessage = e => {
        clearTimeout(timer);
        if (lang === 'python') pool.pythonWarm = true;
        resolve({ ran: true, passed: e.data.ok, stdout: e.data.stdout, error: e.data.error });
      };
      w.onerror = e => {
        clearTimeout(timer);
        w.terminate();
        delete pool[lang];
        resolve({ ran: false, error: `Could not start the ${lang} runtime (${e.message || 'offline?'}).` });
      };
      w.postMessage({ code, tests });
    });
  }

  window.Runners = { available, run, needsDownload: lang => lang === 'python' && !pool.pythonWarm };
})();
