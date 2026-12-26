/* ==========================================================================
   Chess-O-Pedia Lab — page logic
   Board editor · game analysis machine · opening effectiveness explorer
   Plain JavaScript, no external libraries. Depends on:
     app.js            (theme, menu drawer, progress store)
     openings-data.js  (bundled opening catalogue, CC0)
     lab-engine.js     (legal move generation + alpha-beta search)
   This file only runs on analysis.html.
   ========================================================================== */
(function () {
  'use strict';

  var E = window.CHOP_ENGINE;
  if (!E) { return; }

  var DOC = document;
  var START_FEN = E.START_FEN;
  var FILES = 'abcdefgh';
  var GLYPHS = { k: '\u265A', q: '\u265B', r: '\u265C', b: '\u265D', n: '\u265E', p: '\u265F' };
  var PIECE_NAMES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  var TOKEN_KEY = 'chop-lab-token';
  var TABS = ['editor', 'analysis', 'openings'];
  var CLASS_ORDER = ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'];
  var CLASS_LABEL = { best: 'Best', excellent: 'Excellent', good: 'Good', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder' };
  var LIVE_MOVETIME = 650;
  var VERDICT_MOVETIME = 380;
  var REPLY_MOVETIME = 600;
  var HINT_MOVETIME = 800;
  var REVIEW_MOVETIME = 300;
  var DEMO_PGN = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3#';

  /* ----------------------------------------------------------------------
     Small helpers
     ---------------------------------------------------------------------- */
  function $(sel, root) { return (root || DOC).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || DOC).querySelectorAll(sel)); }
  function on(el, ev, fn, opts) { if (el) el.addEventListener(ev, fn, opts); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function fmtInt(n) { return Number(n || 0).toLocaleString('en-US'); }
  function other(color) { return color === 'w' ? 'b' : 'w'; }
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;';
    });
  }
  function sqName(sq) { return FILES[sq & 7] + (8 - (sq >> 3)); }
  function fenKey(fen) { return String(fen || '').trim().split(/\s+/).slice(0, 4).join(' '); }
  function fmtPct(part, total) { return total > 0 ? (part / total * 100).toFixed(1) + '%' : '\u2014'; }
  function setStatus(el, msg, state) {
    if (!el) return;
    el.textContent = msg || '';
    if (msg && state) el.setAttribute('data-state', state); else el.removeAttribute('data-state');
  }
  function copyText(text, done) {
    function fallback() {
      var ok = false;
      try {
        var ta = DOC.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
        DOC.body.appendChild(ta); ta.select(); ok = DOC.execCommand('copy'); DOC.body.removeChild(ta);
      } catch (err) { ok = false; }
      done(ok);
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
        return;
      }
    } catch (err) { /* fall through */ }
    fallback();
  }
  function stackHtml(w, d, b) {
    var total = w + d + b;
    if (!total) return '<span class="sw" style="width:0%"></span><span class="sd" style="width:100%"></span><span class="sb" style="width:0%"></span>';
    return '<span class="sw" style="width:' + (w / total * 100).toFixed(2) + '%"></span>' +
      '<span class="sd" style="width:' + (d / total * 100).toFixed(2) + '%"></span>' +
      '<span class="sb" style="width:' + (b / total * 100).toFixed(2) + '%"></span>';
  }

  /* ----------------------------------------------------------------------
     Engine client — Web Worker when the page is served over http(s),
     main-thread fallback when opened straight from disk (file://).
     ---------------------------------------------------------------------- */
  var Engine = (function () {
    var worker = null;
    var mode = 'pending';
    var seq = 0;
    var pending = {};
    var initPromise;

    function runMain(fen, options) {
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          try { resolve(E.search(fen, options)); } catch (err) { reject(err); }
        }, 0);
      });
    }

    function failOver() {
      if (!worker) return;
      worker = null; mode = 'main';
      Object.keys(pending).forEach(function (id) {
        var p = pending[id]; delete pending[id];
        runMain(p.fen, p.options).then(p.resolve, p.reject);
      });
    }

    function createWorker() {
      if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null);
      return fetch('lab-engine.js').then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      }).then(function (src) {
        var glue = '\nself.onmessage=function(e){var d=e.data;try{self.postMessage({id:d.id,result:self.CHOP_ENGINE.search(d.fen,d.options)});}catch(err){self.postMessage({id:d.id,error:String((err&&err.message)||err)});}};';
        var url = URL.createObjectURL(new Blob([src, glue], { type: 'text/javascript' }));
        var w = new Worker(url);
        w.onmessage = function (ev) {
          var d = ev.data || {};
          var p = pending[d.id];
          if (!p) return;
          delete pending[d.id];
          if (d.error) p.reject(new Error(d.error)); else p.resolve(d.result);
        };
        w.onerror = function () { failOver(); };
        return w;
      }).catch(function () { return null; });
    }

    initPromise = createWorker().then(function (w) {
      if (w && !worker && mode !== 'main') { worker = w; mode = 'worker'; }
      if (mode === 'pending') mode = worker ? 'worker' : 'main';
      return mode;
    });

    function search(fen, options) {
      options = options || {};
      return initPromise.then(function () {
        if (worker) {
          return new Promise(function (resolve, reject) {
            var id = ++seq;
            pending[id] = { resolve: resolve, reject: reject, fen: fen, options: options };
            try { worker.postMessage({ id: id, fen: fen, options: options }); }
            catch (err) { delete pending[id]; runMain(fen, options).then(resolve, reject); }
          });
        }
        return runMain(fen, options);
      });
    }

    return {
      search: search,
      mode: function () { return mode; },
      label: function () { return mode === 'worker' ? 'in-page worker' : 'main thread'; }
    };
  })();

  /* ----------------------------------------------------------------------
     LabBoard — one renderer for the editor, analysis and explorer boards
     ---------------------------------------------------------------------- */
  function LabBoard(el, opts) {
    opts = opts || {};
    this.el = el;
    this.onClick = opts.onClick || null;
    this.onRightClick = opts.onRightClick || null;
    this.flipped = false;
    this.squares = new Array(64);
    this.lastView = null;
    this.el.classList.add('chessboard');
    this.el.setAttribute('role', 'grid');
    if (!this.onClick) { this.el.classList.add('is-locked'); this.el.setAttribute('aria-readonly', 'true'); }
    this.build();
    this.bind();
  }
  LabBoard.prototype.build = function () {
    this.el.textContent = '';
    for (var vr = 0; vr < 8; vr++) {
      for (var vc = 0; vc < 8; vc++) {
        var r = this.flipped ? 7 - vr : vr;
        var c = this.flipped ? 7 - vc : vc;
        var sq = r * 8 + c;
        var b = DOC.createElement('button');
        b.type = 'button';
        b.className = 'sq ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
        b.setAttribute('data-sq', String(sq));
        if (vr === 7) b.setAttribute('data-file', FILES[c]);
        if (vc === 0) b.setAttribute('data-rank', String(8 - r));
        if (!this.onClick) b.tabIndex = -1;
        this.squares[sq] = b;
        this.el.appendChild(b);
      }
    }
    if (this.lastView) this.render(this.lastView);
  };
  LabBoard.prototype.bind = function () {
    var self = this;
    on(this.el, 'click', function (e) {
      var sqEl = e.target.closest ? e.target.closest('.sq') : null;
      if (!sqEl || !self.onClick) return;
      self.onClick(parseInt(sqEl.getAttribute('data-sq'), 10), e);
    });
    on(this.el, 'contextmenu', function (e) {
      var sqEl = e.target.closest ? e.target.closest('.sq') : null;
      if (!sqEl || !self.onRightClick) return;
      e.preventDefault();
      self.onRightClick(parseInt(sqEl.getAttribute('data-sq'), 10), e);
    });
  };
  LabBoard.prototype.setFlipped = function (f) {
    f = !!f;
    if (f === this.flipped) return;
    this.flipped = f;
    this.build();
    if (this.lastView) this.render(this.lastView);
  };
  LabBoard.prototype.render = function (v) {
    this.lastView = v;
    var board = v.board || [];
    var targets = v.targets || {};
    var movable = v.movable || null;
    for (var sq = 0; sq < 64; sq++) {
      var el = this.squares[sq];
      if (!el) continue;
      var p = board[sq] || '';
      var r = sq >> 3, c = sq & 7;
      el.className = 'sq ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
      if (v.selected === sq) el.classList.add('is-selected');
      if (v.last) {
        if (v.last.from === sq) el.classList.add('is-last-from');
        if (v.last.to === sq) el.classList.add('is-last-to');
      }
      if (v.check === sq) el.classList.add('is-check');
      if (v.hint) {
        if (v.hint.from === sq) el.classList.add('is-hint-from');
        if (v.hint.to === sq) el.classList.add('is-hint-to');
      }
      var t = targets[sq];
      if (t) {
        el.classList.add('is-target');
        if (p || t.ep) el.classList.add('is-capture');
      }
      el.textContent = '';
      var name = FILES[c] + (8 - r);
      if (p) {
        var white = p === p.toUpperCase();
        var span = DOC.createElement('span');
        span.className = 'piece ' + (white ? 'w' : 'b');
        span.textContent = GLYPHS[p.toLowerCase()];
        span.setAttribute('aria-hidden', 'true');
        el.appendChild(span);
        if (this.onClick && movable && movable[sq]) el.classList.add('draggable');
        el.setAttribute('aria-label', name + ', ' + (white ? 'white ' : 'black ') + PIECE_NAMES[p.toLowerCase()]);
      } else {
        el.setAttribute('aria-label', name + ', empty');
      }
    }
    this.el.classList.toggle('is-locked', !!v.locked || !this.onClick);
  };
  function boardArray(chess) { return chess.board.slice(); }

  /* ----------------------------------------------------------------------
     Promotion picker (shared by analysis and explorer boards)
     ---------------------------------------------------------------------- */
  var Promo = (function () {
    var pop = $('#promo-pop'), optsEl = $('#promo-options'), cancel = $('#promo-cancel');
    var current = null, prevFocus = null;
    function close() {
      if (!pop || pop.hidden) return;
      pop.hidden = true;
      current = null;
      if (prevFocus && DOC.contains(prevFocus) && prevFocus.focus) { try { prevFocus.focus(); } catch (err) { /* ignore */ } }
      prevFocus = null;
    }
    if (pop) {
      on(cancel, 'click', close);
      on(pop, 'click', function (e) { if (e.target === pop) close(); });
      on(DOC, 'keydown', function (e) { if (e.key === 'Escape' && !pop.hidden) close(); });
    }
    return {
      open: function (color, cb) {
        if (!pop || !optsEl) return;
        prevFocus = DOC.activeElement;
        current = cb;
        optsEl.textContent = '';
        ['q', 'r', 'b', 'n'].forEach(function (t) {
          var b = DOC.createElement('button');
          b.type = 'button'; b.className = 'promo-btn'; b.setAttribute('data-promo', t);
          b.setAttribute('aria-label', (color === 'w' ? 'White ' : 'Black ') + PIECE_NAMES[t]);
          b.innerHTML = '<span class="piece ' + color + '" aria-hidden="true">' + GLYPHS[t] + '</span>';
          on(b, 'click', function () { var fn = current; close(); if (fn) fn(t); });
          optsEl.appendChild(b);
        });
        pop.hidden = false;
        var first = optsEl.querySelector('button');
        if (first) first.focus();
      },
      close: close,
      isOpen: function () { return !!(pop && !pop.hidden); }
    };
  })();

  /* ----------------------------------------------------------------------
     Board editor
     ---------------------------------------------------------------------- */
  var Editor = (function () {
    var boardEl = $('#editor-board');
    if (!boardEl) return { loadFen: function () { return false; } };
    var palEl = $('#editor-palette');
    var hintEl = $('#editor-hint');
    var epEl = $('#editor-ep');
    var fenEl = $('#editor-fen');
    var statusEl = $('#editor-status');
    var halfEl = $('#editor-halfmove');
    var fullEl = $('#editor-fullmove');
    var castleEls = $$('[data-castle]');
    var turnEls = $$('input[name="editor-turn"]');
    var PIECE_ORDER = ['K', 'Q', 'R', 'B', 'N', 'P', 'k', 'q', 'r', 'b', 'n', 'p'];

    var ed = { board: new Array(64), turn: 'w', castling: { K: false, Q: false, k: false, q: false }, ep: '-', halfmove: 0, fullmove: 1, tool: 'move', piece: 'K', selected: -1 };

    var board = new LabBoard(boardEl, { onClick: onSquare, onRightClick: onRight });

    function edFen() {
      var rows = [];
      for (var r = 0; r < 8; r++) {
        var s = '', empty = 0;
        for (var c = 0; c < 8; c++) {
          var p = ed.board[r * 8 + c];
          if (!p) empty++;
          else { if (empty) { s += empty; empty = 0; } s += p; }
        }
        if (empty) s += empty;
        rows.push(s);
      }
      var rights = '';
      ['K', 'Q', 'k', 'q'].forEach(function (ch) { if (ed.castling[ch]) rights += ch; });
      var ep = /^[a-h][36]$/.test(ed.ep) ? ed.ep : '-';
      var half = clamp(Math.floor(Number(ed.halfmove)) || 0, 0, 999);
      var full = clamp(Math.floor(Number(ed.fullmove)) || 1, 1, 9999);
      return [rows.join('/'), ed.turn, rights || '-', ep, half, full].join(' ');
    }

    function refreshFen() {
      if (fenEl && DOC.activeElement !== fenEl) fenEl.value = edFen();
    }

    function hintText() {
      if (ed.tool === 'move') return 'Move tool: click a piece, then click its destination square. Right-click any square to clear it.';
      if (ed.tool === 'erase') return 'Eraser: click a square to clear it.';
      var white = ed.piece === ed.piece.toUpperCase();
      var type = ed.piece.toLowerCase();
      return 'Placing ' + (white ? 'white ' : 'black ') + PIECE_NAMES[type] + 's: click squares to place them. Right-click clears a square.';
    }

    function refreshPalette() {
      if (!palEl) return;
      $$('.pal-btn', palEl).forEach(function (b) {
        var active = b.hasAttribute('data-piece') ? (ed.tool === 'place' && ed.piece === b.getAttribute('data-piece')) : (ed.tool === b.getAttribute('data-tool'));
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (hintEl) hintEl.textContent = hintText();
    }

    function render() {
      board.render({ board: ed.board, selected: ed.tool === 'move' ? ed.selected : -1 });
      refreshPalette();
    }

    function syncControls() {
      turnEls.forEach(function (r) { r.checked = r.value === ed.turn; });
      castleEls.forEach(function (cb) { cb.checked = !!ed.castling[cb.getAttribute('data-castle')]; });
      if (epEl) { epEl.value = ed.ep; if (epEl.value !== ed.ep) epEl.value = '-'; }
      if (halfEl) halfEl.value = String(ed.halfmove);
      if (fullEl) fullEl.value = String(ed.fullmove);
    }

    function validate() {
      var wk = 0, bk = 0;
      for (var i = 0; i < 64; i++) { if (ed.board[i] === 'K') wk++; else if (ed.board[i] === 'k') bk++; }
      if (wk !== 1 || bk !== 1) {
        return { ok: false, msg: 'A position needs exactly one white king and one black king (found ' + wk + ' white, ' + bk + ' black). Use the palette to add the missing king.' };
      }
      var c;
      try { c = new E.Chess(edFen()); } catch (err) { return { ok: false, msg: err.message }; }
      if (c.inCheck(other(c.turn))) {
        return { ok: false, msg: 'Illegal position: ' + (c.turn === 'w' ? 'Black' : 'White') + ' is in check, but it is ' + (c.turn === 'w' ? 'White' : 'Black') + "'s turn to move." };
      }
      return { ok: true, msg: '' };
    }

    function afterEdit(quiet) {
      render();
      refreshFen();
      if (!quiet) {
        var v = validate();
        setStatus(statusEl, v.ok ? '' : v.msg, v.ok ? '' : 'warn');
      }
    }

    function loadFen(fen, msg) {
      var c = new E.Chess(fen);
      ed.board = c.board.slice();
      ed.turn = c.turn;
      ed.castling = { K: c.castling.indexOf('K') >= 0, Q: c.castling.indexOf('Q') >= 0, k: c.castling.indexOf('k') >= 0, q: c.castling.indexOf('q') >= 0 };
      ed.ep = (c.ep >= 0 && /^[a-h][36]$/.test(sqName(c.ep))) ? sqName(c.ep) : '-';
      ed.halfmove = c.halfmove;
      ed.fullmove = c.fullmove;
      ed.selected = -1;
      syncControls();
      render();
      if (fenEl) fenEl.value = edFen();
      setStatus(statusEl, msg || '', msg ? 'success' : '');
      return true;
    }

    function onSquare(sq) {
      if (ed.tool === 'place') {
        ed.board[sq] = ed.piece;
        afterEdit();
        return;
      }
      if (ed.tool === 'erase') {
        if (ed.board[sq]) { ed.board[sq] = ''; afterEdit(); }
        return;
      }
      if (ed.selected < 0) {
        if (ed.board[sq]) { ed.selected = sq; render(); }
        return;
      }
      if (ed.selected === sq) { ed.selected = -1; render(); return; }
      ed.board[sq] = ed.board[ed.selected];
      ed.board[ed.selected] = '';
      ed.selected = -1;
      afterEdit();
    }

    function onRight(sq) {
      var changed = false;
      if (ed.board[sq]) { ed.board[sq] = ''; changed = true; }
      if (ed.selected === sq) { ed.selected = -1; render(); }
      if (changed) afterEdit();
    }

    /* Palette */
    if (palEl) {
      var html = '<div class="pal-group pal-pieces" role="group" aria-label="Pieces to place">';
      PIECE_ORDER.forEach(function (p) {
        var white = p === p.toUpperCase();
        var label = (white ? 'White ' : 'Black ') + PIECE_NAMES[p.toLowerCase()];
        html += '<button class="pal-btn" type="button" data-piece="' + p + '" aria-pressed="false" aria-label="Place ' + label + '" title="Place ' + label + '"><span class="piece ' + (white ? 'w' : 'b') + '" aria-hidden="true">' + GLYPHS[p.toLowerCase()] + '</span></button>';
      });
      html += '</div><div class="pal-group pal-tools" role="group" aria-label="Editing tools">' +
        '<button class="pal-btn" type="button" data-tool="move" aria-pressed="true" title="Move a piece from one square to another"><span class="pal-tool-glyph" aria-hidden="true">\u21c4</span><span>Move</span></button>' +
        '<button class="pal-btn" type="button" data-tool="erase" aria-pressed="false" title="Clear a square"><span class="pal-tool-glyph" aria-hidden="true">\u232b</span><span>Erase</span></button>' +
        '</div>';
      palEl.innerHTML = html;
      on(palEl, 'click', function (e) {
        var btn = e.target.closest ? e.target.closest('.pal-btn') : null;
        if (!btn) return;
        if (btn.hasAttribute('data-piece')) { ed.tool = 'place'; ed.piece = btn.getAttribute('data-piece'); }
        else if (btn.hasAttribute('data-tool')) { ed.tool = btn.getAttribute('data-tool'); }
        ed.selected = -1;
        render();
      });
    }

    /* En passant options: target squares behind a double pawn push. */
    if (epEl) {
      var opts = '<option value="-">None</option>';
      ['6', '3'].forEach(function (rank) {
        for (var f = 0; f < 8; f++) opts += '<option value="' + FILES[f] + rank + '">' + FILES[f] + rank + '</option>';
      });
      epEl.innerHTML = opts;
      on(epEl, 'change', function () { ed.ep = epEl.value; afterEdit(); });
    }
    castleEls.forEach(function (cb) {
      on(cb, 'change', function () { ed.castling[cb.getAttribute('data-castle')] = cb.checked; afterEdit(); });
    });
    turnEls.forEach(function (r) {
      on(r, 'change', function () { if (r.checked) { ed.turn = r.value; afterEdit(); } });
    });
    on(halfEl, 'input', function () { ed.halfmove = clamp(Math.floor(Number(halfEl.value)) || 0, 0, 999); refreshFen(); });
    on(halfEl, 'blur', function () { halfEl.value = String(ed.halfmove); });
    on(fullEl, 'input', function () { ed.fullmove = clamp(Math.floor(Number(fullEl.value)) || 1, 1, 9999); refreshFen(); });
    on(fullEl, 'blur', function () { fullEl.value = String(ed.fullmove); });

    on($('#editor-load-fen'), 'click', function () {
      var raw = (fenEl.value || '').trim().replace(/\s+/g, ' ');
      if (!raw) { setStatus(statusEl, 'Paste a FEN first, or edit the board directly.', 'warn'); fenEl.focus(); return; }
      var parts = raw.split(' ');
      if (parts.length === 1) raw += ' w - - 0 1';
      else if (parts.length === 2) raw += ' - - 0 1';
      else if (parts.length === 3) raw += ' - 0 1';
      else if (parts.length === 4) raw += ' 0 1';
      try {
        loadFen(raw, 'FEN loaded. You can keep editing or analyse this position.');
      } catch (err) {
        setStatus(statusEl, 'Could not load that FEN: ' + (err && err.message ? err.message : 'invalid format') + '.', 'error');
      }
    });
    on($('#editor-copy-fen'), 'click', function () {
      copyText(edFen(), function (ok) {
        setStatus(statusEl, ok ? 'FEN copied to the clipboard.' : 'Copy was blocked by the browser. Select the FEN box and copy it manually.', ok ? 'success' : 'warn');
      });
    });
    on($('#editor-start'), 'click', function () { loadFen(START_FEN, 'Starting position restored.'); });
    on($('#editor-clear'), 'click', function () {
      ed.board = new Array(64); ed.turn = 'w'; ed.castling = { K: false, Q: false, k: false, q: false };
      ed.ep = '-'; ed.halfmove = 0; ed.fullmove = 1; ed.selected = -1;
      syncControls(); render(); refreshFen();
      setStatus(statusEl, 'Board cleared. Place both kings (and any other pieces) with the palette, then analyse.', 'warn');
    });
    on($('#editor-analyse'), 'click', function () {
      var v = validate();
      if (!v.ok) { setStatus(statusEl, v.msg, 'error'); return; }
      Analysis.startFromFen(edFen(), 'Position loaded from the board editor. Play moves to build a game, or run a review at the end.');
    });

    loadFen(START_FEN, '');
    return {
      loadFen: function (fen, msg) {
        try { return loadFen(fen, msg || 'Position loaded into the editor.'); }
        catch (err) { setStatus(statusEl, 'Could not load that position: ' + (err && err.message ? err.message : 'invalid FEN') + '.', 'error'); return false; }
      }
    };
  })();

  /* ----------------------------------------------------------------------
     Move grading — win-probability model shared by live verdicts and review
     ---------------------------------------------------------------------- */
  function resWinProb(res, color) {
    if (!res) return 0.5;
    if (res.gameOver) {
      if (res.gameOver.checkmate) return res.gameOver.winner === color ? 1 : 0;
      return 0.5;
    }
    if (res.mateWhite != null) {
      var m = color === 'w' ? res.mateWhite : -res.mateWhite;
      return m > 0 ? 1 : 0;
    }
    var cp = color === 'w' ? res.cpWhite : -res.cpWhite;
    return 1 / (1 + Math.exp(-0.00368208 * cp));
  }
  function winProbToCp(p) {
    p = clamp(p, 0.001, 0.999);
    return Math.log(p / (1 - p)) / 0.00368208;
  }
  function evalLoss(parentRes, childRes, color) {
    if (!parentRes || !childRes) return 0;
    var before = winProbToCp(resWinProb(parentRes, color));
    var after = winProbToCp(resWinProb(childRes, color));
    return Math.max(0, Math.round(before - after));
  }
  function moveAccuracy(parentRes, childRes, color) {
    if (!parentRes || !childRes) return 0;
    var drop = Math.max(0, resWinProb(parentRes, color) * 100 - resWinProb(childRes, color) * 100);
    return clamp(103.1668 * Math.exp(-0.04354 * drop) - 3.1669, 0, 100);
  }
  function classifyMove(uci, bestUci, loss) {
    if (bestUci && uci === bestUci) return 'best';
    if (loss <= 8) return 'best';
    if (loss <= 25) return 'excellent';
    if (loss <= 60) return 'good';
    if (loss <= 120) return 'inaccuracy';
    if (loss <= 250) return 'mistake';
    return 'blunder';
  }
  function evalInfo(res) {
    if (!res) return { text: '0.00', verdict: 'Load a position or make a move to begin.', white: 0.5, tone: 0 };
    if (res.gameOver) {
      if (res.gameOver.checkmate) {
        var whiteWon = res.gameOver.winner === 'w';
        return { text: whiteWon ? '1-0' : '0-1', verdict: 'Checkmate \u2014 ' + (whiteWon ? 'White' : 'Black') + ' wins.', white: whiteWon ? 1 : 0, tone: whiteWon ? 1 : -1 };
      }
      return { text: '\u00bd\u2013\u00bd', verdict: 'Stalemate \u2014 the game is a draw.', white: 0.5, tone: 0 };
    }
    if (res.mateWhite != null) {
      var m = res.mateWhite, side = m > 0 ? 'White' : 'Black', n = Math.abs(m);
      return { text: (m > 0 ? 'M' : '-M') + n, verdict: side + ' has a forced mate in ' + n + '.', white: m > 0 ? 1 : 0, tone: m > 0 ? 1 : -1 };
    }
    var cp = res.cpWhite || 0, a = Math.abs(cp);
    var lead = a < 30 ? 'Roughly equal.' : (cp > 0 ? 'White' : 'Black') + (a < 90 ? ' is slightly better.' : (a < 250 ? ' is clearly better.' : ' is winning.'));
    return { text: (cp > 0 ? '+' : cp < 0 ? '-' : '') + (a / 100).toFixed(2), verdict: lead, white: resWinProb(res, 'w'), tone: cp > 0 ? 1 : cp < 0 ? -1 : 0 };
  }
  function moveLabel(rec) { return rec.num + (rec.color === 'w' ? '. ' : '... ') + rec.san; }
  function verdictTextFor(cls, move, parentRes, childRes, loss) {
    var alt = parentRes && parentRes.bestSan && parentRes.bestSan !== move.san ? parentRes.bestSan : '';
    if (childRes && childRes.gameOver) {
      if (childRes.gameOver.checkmate) return 'Checkmate \u2014 the game ends here.';
      return 'Stalemate \u2014 the game is drawn.';
    }
    if (cls === 'best') return alt ? 'Best \u2014 as strong as the engine\u2019s top choice, ' + alt + '.' : 'Best \u2014 the engine\u2019s top choice.';
    if (cls === 'excellent') return 'Excellent \u2014 almost as strong as ' + alt + '.';
    if (cls === 'good') return 'Good \u2014 a solid move' + (alt ? '. The engine preferred ' + alt + '.' : '.');
    if (cls === 'inaccuracy') return 'Inaccuracy \u2014 the evaluation slips by roughly ' + loss + ' centipawns' + (alt ? '. ' + alt + ' was stronger.' : '.');
    if (cls === 'mistake') return 'Mistake \u2014 about ' + loss + ' centipawns lost' + (alt ? '. ' + alt + ' kept a much better game.' : '.');
    return 'Blunder \u2014 a serious slip, about ' + loss + ' centipawns lost' + (alt ? '. ' + alt + ' was the move.' : '.');
  }
  function gradeMove(rec, parentRes, childRes) {
    var color = rec.color;
    var loss = evalLoss(parentRes, childRes, color);
    var mateDelivered = !!(childRes && childRes.gameOver && childRes.gameOver.checkmate);
    var cls = mateDelivered ? 'best' : classifyMove(rec.uci, parentRes && parentRes.bestUci, loss);
    return {
      class: cls,
      loss: mateDelivered ? 0 : loss,
      accuracy: moveAccuracy(parentRes, childRes, color),
      bestSan: parentRes && parentRes.bestSan || '',
      bestUci: parentRes && parentRes.bestUci || '',
      eval: evalInfo(childRes).text,
      text: verdictTextFor(cls, rec, parentRes, childRes, loss)
    };
  }

  /* ----------------------------------------------------------------------
     Game analysis machine
     ---------------------------------------------------------------------- */
  var Analysis = (function () {
    var boardEl = $('#an-board');
    var barEl = $('#eval-bar'), fillEl = $('#an-eval-bar');
    var evalEl = $('#an-eval'), verdictEl = $('#an-verdict'), bestEl = $('#an-bestline'), metaEl = $('#an-meta');
    var stateEl = $('#an-engine-state'), statusEl = $('#an-status');
    var vCard = $('#an-verdict-card'), vBadge = $('#an-verdict-badge'), vMove = $('#an-verdict-move'), vText = $('#an-verdict-text');
    var moveListEl = $('#move-list'), graphEl = $('#eval-graph'), summaryEl = $('#review-summary');
    var progressEl = $('#review-progress'), reviewBtn = $('#btn-review'), cancelBtn = $('#btn-cancel-review');
    var pgnEl = $('#an-pgn'), pgnStatusEl = $('#an-pgn-status'), detailsEl = $('#an-pgn-details');
    var oppEl = $('#an-opponent'), undoBtn = $('#an-undo'), hintBtn = $('#an-hint'), flipBtn = $('#an-flip'), resetBtn = $('#an-reset');
    var board = new LabBoard(boardEl, { onClick: onBoardClick });

    var an = {
      startFen: START_FEN, headers: {}, result: '', resultAuto: true,
      moves: [], viewPly: 0, orientation: 'w', selected: -1, legal: [],
      cache: {}, liveTicket: 0, oppTicket: 0, thinkingOpponent: false,
      lastRes: null, lastResFen: '', hint: null, opponent: 'off', review: null
    };
    var VERDICT_DEFAULT = 'Play a move and the engine will tell you how good it was and what it preferred instead.';

    /* ---- position helpers ---- */
    function fenAt(p) { return p <= 0 ? an.startFen : an.moves[p - 1].fenAfter; }
    function canInteract() { return !(an.review && an.review.running) && !an.thinkingOpponent; }

    /* ---- board + status ---- */
    function renderBoard() {
      var c = new E.Chess(fenAt(an.viewPly));
      var targets = {};
      if (an.selected >= 0) an.legal.forEach(function (m) { targets[m.to] = { ep: !!m.ep }; });
      var movable = null;
      if (canInteract()) {
        movable = {};
        for (var i = 0; i < 64; i++) {
          var p = c.board[i];
          if (p && (p === p.toUpperCase() ? 'w' : 'b') === c.turn) movable[i] = true;
        }
      }
      var last = an.viewPly > 0 ? { from: an.moves[an.viewPly - 1].from, to: an.moves[an.viewPly - 1].to } : null;
      var checkSq = c.inCheck(c.turn) ? c.kingSquare(c.turn) : -1;
      var hint = an.hint && an.hint.ply === an.viewPly ? an.hint : null;
      board.render({
        board: c.board, selected: an.selected, targets: targets, last: last, check: checkSq,
        hint: hint ? { from: hint.from, to: hint.to } : null, movable: movable, locked: !canInteract()
      });
    }
    function renderStatusPill() {
      var c = new E.Chess(fenAt(an.viewPly));
      var legal = c.legalMoves(), check = c.inCheck(c.turn);
      statusEl.setAttribute('data-turn', c.turn);
      if (!legal.length) {
        statusEl.textContent = check ? 'Checkmate \u00b7 ' + (c.turn === 'w' ? 'Black' : 'White') + ' wins' : 'Stalemate \u00b7 draw';
        statusEl.setAttribute('data-state', 'over');
      } else {
        statusEl.textContent = an.thinkingOpponent ? 'Engine is thinking\u2026' : (c.turn === 'w' ? 'White' : 'Black') + ' to move' + (check ? ' \u00b7 check' : '');
        statusEl.setAttribute('data-state', check ? 'check' : '');
      }
    }

    /* ---- engine panel ---- */
    function setEngineState(state, text) {
      if (!stateEl) return;
      stateEl.setAttribute('data-state', state);
      stateEl.textContent = text;
    }
    function bestLineHtml(res, fen) {
      if (res.gameOver) return escapeHtml('Game over \u2014 no legal moves.');
      if (!res.pvSan || !res.pvSan.length) return '';
      var c = new E.Chess(fen || res.fen);
      var num = c.fullmove || 1, turn = c.turn, out = [];
      for (var i = 0; i < res.pvSan.length; i++) {
        if (turn === 'w') out.push(num + '.');
        else if (i === 0) out.push(num + '...');
        out.push(res.pvSan[i]);
        if (turn === 'b') num++;
        turn = other(turn);
      }
      return escapeHtml(out.join(' '));
    }
    function applyEval(res, fen) {
      an.lastRes = res;
      an.lastResFen = fen || (res && res.fen) || '';
      var info = evalInfo(res);
      evalEl.textContent = info.text;
      evalEl.classList.toggle('is-white', info.tone > 0);
      evalEl.classList.toggle('is-black', info.tone < 0);
      verdictEl.textContent = info.verdict;
      bestEl.innerHTML = bestLineHtml(res, an.lastResFen);
      metaEl.textContent = 'Depth ' + res.depth + ' \u00b7 ' + fmtInt(res.nodes) + ' nodes \u00b7 ' + res.timeMs + ' ms \u00b7 ' + Engine.label();
      fillEl.style.height = clamp(info.white * 100, 2, 98).toFixed(1) + '%';
      barEl.classList.remove('is-thinking');
      barEl.setAttribute('aria-label', 'Evaluation bar: ' + info.verdict);
      setEngineState('done', res.gameOver ? 'Game over' : 'Analysed');
    }
    function setVerdictCard(tone, badge, move, text) {
      vCard.setAttribute('data-tone', tone);
      vBadge.textContent = badge;
      vMove.textContent = move || '';
      vText.textContent = text || '';
    }
    function showVerdict(rec) {
      var g = rec.grade;
      if (!g) { showVerdictForPosition(); return; }
      setVerdictCard(g.class, CLASS_LABEL[g.class], moveLabel(rec), g.text);
    }
    function showVerdictPending(rec) {
      setVerdictCard('neutral', 'Move verdict', moveLabel(rec), 'Grading the move\u2026 comparing it with the engine\u2019s preferred continuation.');
    }
    function showVerdictForPosition() {
      var rec = an.viewPly > 0 ? an.moves[an.viewPly - 1] : null;
      if (rec && rec.grade) { showVerdict(rec); return; }
      if (rec) { setVerdictCard('neutral', 'Move verdict', moveLabel(rec), 'This move has not been graded yet. Run a game review to grade every move.'); return; }
      if (an.viewPly === 0 && an.moves.length === 0) {
        setVerdictCard('neutral', 'Move verdict', '', an.startFen === START_FEN ? VERDICT_DEFAULT : 'Starting from your custom position. Play a move and the engine will grade it.');
      } else {
        setVerdictCard('neutral', 'Move verdict', '', 'Starting position \u2014 step forward through the moves to see how each one was graded.');
      }
    }

    /* ---- live analysis of the viewed position ---- */
    function analyseCurrent(opts) {
      opts = opts || {};
      var fen = fenAt(an.viewPly);
      var ticket = ++an.liveTicket;
      an.lastRes = null; an.lastResFen = ''; an.hint = null;
      var cached = !opts.force && an.cache[fen];
      if (cached) {
        applyEval(cached, fen);
      } else {
        setEngineState('thinking', 'Thinking\u2026');
        barEl.classList.add('is-thinking');
        evalEl.textContent = '\u2026';
        evalEl.classList.remove('is-white', 'is-black');
        verdictEl.textContent = 'Evaluating the position\u2026';
        bestEl.textContent = '';
        metaEl.textContent = 'Searching\u2026';
        Engine.search(fen, { movetime: LIVE_MOVETIME }).then(function (res) {
          an.cache[fen] = res;
          if (ticket !== an.liveTicket) return;
          applyEval(res, fen);
        }).catch(function (err) {
          if (ticket !== an.liveTicket) return;
          setEngineState('error', 'Engine error');
          barEl.classList.remove('is-thinking');
          metaEl.textContent = 'Engine error: ' + (err && err.message ? err.message : 'unknown');
        });
      }
      showVerdictForPosition();
    }

    /* ---- moves ---- */
    function resetEnginePanel() {
      an.lastRes = null; an.lastResFen = '';
      evalEl.textContent = '0.00'; evalEl.classList.remove('is-white', 'is-black');
      verdictEl.textContent = 'Load a position or make a move to begin.';
      bestEl.textContent = '';
      metaEl.textContent = 'Depth \u2014 \u00b7 \u2014 nodes \u00b7 \u2014 ms';
      fillEl.style.height = '50%';
      barEl.classList.remove('is-thinking');
      barEl.setAttribute('aria-label', 'Evaluation bar: equal');
    }

    function playMove(m, opts) {
      opts = opts || {};
      var c = new E.Chess(fenAt(an.viewPly));
      var legal = c.legalMoves();
      var rec = {
        uci: c.moveToUci(m), san: c.san(m, legal), from: m.from, to: m.to, promotion: m.promotion || '',
        color: c.turn, num: c.fullmove, fenBefore: c.fen(), fenAfter: '', grade: null
      };
      c.makeMove(m);
      rec.fenAfter = c.fen();
      if (an.viewPly < an.moves.length) an.moves = an.moves.slice(0, an.viewPly);
      an.moves.push(rec);
      an.viewPly = an.moves.length;
      an.selected = -1; an.legal = []; an.hint = null;
      if (an.review) clearReview();
      renderBoard(); renderStatusPill(); renderMoves(); updateButtons();
      afterMovePlayed(rec, opts.parentRes, !!opts.fromEngine);
    }

    function afterMovePlayed(rec, parentRes, fromEngine) {
      var ticket = ++an.liveTicket;
      an.lastRes = null; an.lastResFen = '';
      setEngineState('thinking', 'Thinking\u2026');
      barEl.classList.add('is-thinking');
      fillEl.style.height = '50%';
      showVerdictPending(rec);
      var fenBefore = rec.fenBefore, fenAfter = rec.fenAfter;
      Promise.resolve().then(function () {
        if (parentRes) return parentRes;
        if (an.cache[fenBefore]) return an.cache[fenBefore];
        return Engine.search(fenBefore, { movetime: VERDICT_MOVETIME });
      }).then(function (pRes) {
        if (pRes) an.cache[fenBefore] = pRes;
        return Engine.search(fenAfter, { movetime: VERDICT_MOVETIME }).then(function (cRes) { return { p: pRes, c: cRes }; });
      }).then(function (pair) {
        an.cache[fenAfter] = pair.c;
        rec.grade = gradeMove(rec, pair.p, pair.c);
        if (ticket !== an.liveTicket || an.viewPly !== an.moves.length || an.moves[an.moves.length - 1] !== rec) return;
        applyEval(pair.c, fenAfter);
        showVerdict(rec);
        renderMoves();
        updateButtons();
        if (!fromEngine) maybeEngineMove();
      }).catch(function (err) {
        if (ticket !== an.liveTicket) return;
        setEngineState('error', 'Engine error');
        barEl.classList.remove('is-thinking');
        setVerdictCard('neutral', 'Move verdict', moveLabel(rec), 'The in-page engine could not grade this move: ' + (err && err.message ? err.message : 'unknown error') + '.');
      });
    }

    function chooseMove(cands, c) {
      if (cands.length === 1) { playMove(cands[0]); return; }
      var color = c.turn, fenBefore = c.fen();
      Promo.open(color, function (piece) {
        var atFen = fenAt(an.viewPly);
        if (atFen !== fenBefore || !canInteract()) return;
        var cc = new E.Chess(atFen);
        var lm = cc.legalMoves();
        var pick = null;
        for (var i = 0; i < lm.length; i++) {
          var mm = lm[i];
          if (cands[0] && mm.from === cands[0].from && mm.to === cands[0].to && String(mm.promotion || '').toLowerCase() === piece) { pick = mm; break; }
        }
        if (pick) playMove(pick);
      });
    }

    function onBoardClick(sq) {
      if (!canInteract()) return;
      var c = new E.Chess(fenAt(an.viewPly));
      if (an.selected >= 0) {
        var cands = an.legal.filter(function (m) { return m.to === sq; });
        if (cands.length) { chooseMove(cands, c); return; }
      }
      var p = c.pieceAt(sq);
      if (p && (p === p.toUpperCase() ? 'w' : 'b') === c.turn) {
        if (an.selected === sq) { an.selected = -1; an.legal = []; }
        else {
          an.selected = sq;
          an.legal = c.legalMoves().filter(function (m) { return m.from === sq; });
        }
      } else {
        an.selected = -1; an.legal = [];
      }
      renderBoard();
    }

    function maybeEngineMove() {
      if (an.opponent === 'off' || an.thinkingOpponent || (an.review && an.review.running)) return;
      if (an.viewPly !== an.moves.length) return;
      var fen = fenAt(an.moves.length);
      var c = new E.Chess(fen);
      if (c.turn !== an.opponent) return;
      if (!c.legalMoves().length) return;
      var ticket = ++an.oppTicket;
      var live = ++an.liveTicket;
      an.thinkingOpponent = true;
      renderBoard(); renderStatusPill();
      setEngineState('thinking', 'Engine is thinking\u2026');
      barEl.classList.add('is-thinking');
      Engine.search(fen, { movetime: REPLY_MOVETIME }).then(function (res) {
        if (ticket !== an.oppTicket) return;
        an.thinkingOpponent = false;
        an.cache[fen] = res;
        if (live !== an.liveTicket || an.viewPly !== an.moves.length) { renderBoard(); renderStatusPill(); return; }
        var cc = new E.Chess(fen);
        var lm = cc.legalMoves();
        var mv = cc.moveFromUci(res.bestUci, lm) || lm[0];
        renderBoard(); renderStatusPill();
        playMove(mv, { parentRes: res, fromEngine: true });
      }).catch(function () {
        if (ticket !== an.oppTicket) return;
        an.thinkingOpponent = false;
        renderBoard(); renderStatusPill();
        analyseCurrent({ force: true });
      });
    }

    function cancelEngine() {
      an.oppTicket++;
      if (an.thinkingOpponent) {
        an.thinkingOpponent = false;
        renderBoard();
      }
      renderStatusPill();
    }

    function setViewPly(p) {
      if (an.review && an.review.running) return;
      p = clamp(p, 0, an.moves.length);
      if (p === an.viewPly) return;
      an.viewPly = p;
      an.selected = -1; an.legal = []; an.hint = null;
      if (p !== an.moves.length) cancelEngine();
      renderBoard(); renderStatusPill(); renderMoves();
      analyseCurrent({});
    }

    function renderMoves() {
      if (!moveListEl) return;
      var moves = an.moves;
      if (!moves.length) {
        moveListEl.innerHTML = '<div class="rv-empty">No moves yet \u2014 play on the board or import a PGN, then press Review game to grade every move.</div>';
        if (an.review) renderGraphFor(an.review);
        return;
      }
      function btn(m, idx) {
        var g = m.grade;
        var cls = 'rv-move' + (g ? ' cls-' + g.class : '') + (idx + 1 === an.viewPly ? ' is-current' : '') + (idx + 1 > an.viewPly ? ' is-future' : '');
        var title = g ? g.text : 'Not graded yet';
        return '<button class="' + cls + '" type="button" data-ply="' + (idx + 1) + '" title="' + escapeHtml(title) + '"><i></i><span class="rv-san">' + escapeHtml(m.san) + '</span><span class="rv-eval">' + (g ? escapeHtml(g.eval) : '') + '</span></button>';
      }
      var html = '', i = 0;
      if (moves[0].color === 'b') {
        html += '<div class="rv-row"><span class="rv-num">' + moves[0].num + '.</span><span class="rv-pad"></span>' + btn(moves[0], 0) + '</div>';
        i = 1;
      }
      for (; i < moves.length; i += 2) {
        html += '<div class="rv-row"><span class="rv-num">' + moves[i].num + '.</span>' + btn(moves[i], i) + (moves[i + 1] ? btn(moves[i + 1], i + 1) : '<span class="rv-pad"></span>') + '</div>';
      }
      moveListEl.innerHTML = html;
      if (an.review) renderGraphFor(an.review);
    }

    function updateButtons() {
      var running = !!(an.review && an.review.running);
      undoBtn.disabled = running || an.moves.length === 0;
      hintBtn.disabled = running || an.thinkingOpponent;
      if (reviewBtn) reviewBtn.disabled = running;
      if (cancelBtn) cancelBtn.hidden = !running;
    }

    /* ---- board controls ---- */
    on(undoBtn, 'click', function () {
      if (an.review && an.review.running) return;
      if (!an.moves.length) return;
      an.moves.pop();
      an.viewPly = Math.min(an.viewPly, an.moves.length);
      an.selected = -1; an.legal = []; an.hint = null;
      cancelEngine();
      if (an.review) clearReview();
      renderBoard(); renderStatusPill(); renderMoves(); updateButtons();
      analyseCurrent({});
    });
    on(flipBtn, 'click', function () {
      an.orientation = other(an.orientation);
      board.setFlipped(an.orientation === 'b');
      barEl.classList.toggle('is-flipped', an.orientation === 'b');
      renderBoard();
    });
    on(resetBtn, 'click', function () {
      if (an.review && an.review.running) return;
      cancelEngine();
      an.moves = []; an.viewPly = 0; an.selected = -1; an.legal = []; an.hint = null;
      if (an.review) clearReview();
      renderBoard(); renderStatusPill(); renderMoves(); updateButtons();
      resetEnginePanel();
      analyseCurrent({});
    });
    on(hintBtn, 'click', function () {
      if (an.review && an.review.running) return;
      var fen = fenAt(an.viewPly);
      var c = new E.Chess(fen);
      if (!c.legalMoves().length) return;
      hintBtn.disabled = true;
      setEngineState('thinking', 'Finding a hint\u2026');
      var token = an.oppTicket;
      Engine.search(fen, { movetime: HINT_MOVETIME }).then(function (res) {
        hintBtn.disabled = false;
        an.cache[fen] = res;
        if (fenAt(an.viewPly) !== fen || token !== an.oppTicket) return;
        var cc = new E.Chess(fen);
        var m = cc.moveFromUci(res.bestUci);
        if (!m) return;
        an.hint = { from: m.from, to: m.to, ply: an.viewPly };
        an.selected = -1; an.legal = [];
        renderBoard();
        var info = evalInfo(res);
        setVerdictCard('neutral', 'Engine hint', (cc.turn === 'w' ? cc.fullmove + '. ' : cc.fullmove + '... ') + res.bestSan, 'Try ' + res.bestSan + ' \u2014 ' + info.verdict.charAt(0).toLowerCase() + info.verdict.slice(1) + ' The highlighted squares show the move.');
        if (!an.lastRes) applyEval(res, fen);
      }).catch(function () {
        hintBtn.disabled = false;
        setEngineState('error', 'Engine error');
      });
    });
    on(moveListEl, 'click', function (e) {
      var btn = e.target.closest ? e.target.closest('.rv-move[data-ply]') : null;
      if (!btn) return;
      setViewPly(parseInt(btn.getAttribute('data-ply'), 10));
    });
    on(oppEl, 'change', function () {
      an.opponent = oppEl.value || 'off';
      if (an.thinkingOpponent) {
        cancelEngine();
        analyseCurrent({ force: true });
      }
      maybeEngineMove();
    });

    /* ---- evaluation graph ---- */
    function resetGraph() {
      if (graphEl) graphEl.innerHTML = '<div class="graph-empty">The evaluation graph appears after a game review.</div>';
    }
    function renderGraphFor(rv) {
      if (!graphEl || !rv || !rv.evals || !rv.evals.length) { resetGraph(); return; }
      var evals = rv.evals, n = evals.length - 1;
      var W = 600, H = 150, L = 8, R = 8, T = 22, B = 22;
      var plotW = W - L - R, plotH = H - T - B;
      function X(i) { return L + (n ? i * plotW / n : plotW / 2); }
      function Y(i) { return T + (1 - resWinProb(evals[i], 'w')) * plotH; }
      var pts = [], i;
      for (i = 0; i <= n; i++) pts.push(X(i).toFixed(1) + ',' + Y(i).toFixed(1));
      var bottom = T + plotH, top = T, mid = T + plotH / 2;
      var whiteArea = 'M' + X(0).toFixed(1) + ',' + bottom + ' L' + pts.join(' L') + ' L' + X(n).toFixed(1) + ',' + bottom + ' Z';
      var blackArea = 'M' + X(0).toFixed(1) + ',' + top + ' L' + pts.join(' L') + ' L' + X(n).toFixed(1) + ',' + top + ' Z';
      var svg = '<svg viewBox="0 0 600 150" role="img" aria-label="Evaluation graph: White advantage rises toward the top">';
      svg += '<path class="eg-black" d="' + blackArea + '"/>';
      svg += '<path class="eg-white" d="' + whiteArea + '"/>';
      svg += '<line class="eg-mid" x1="' + L + '" y1="' + mid + '" x2="' + (W - R) + '" y2="' + mid + '"/>';
      svg += '<polyline class="eg-line" points="' + pts.join(' ') + '"/>';
      var labelEvery = 2;
      while (n / labelEvery > 10) labelEvery += 2;
      svg += '<text class="eg-axis" x="8" y="13">White edge</text>';
      var lastNum = 0;
      for (i = 0; i <= n; i++) {
        var cls = i === 0 ? 'is-neut' : 'cls-' + rv.grades[i - 1].class;
        var tip = i === 0 ? 'Starting position' : moveLabel(rv.moves[i - 1]) + ' \u2014 ' + CLASS_LABEL[rv.grades[i - 1].class];
        svg += '<circle class="eg-dot ' + cls + '" cx="' + X(i).toFixed(1) + '" cy="' + Y(i).toFixed(1) + '" r="' + (i === 0 || i === n ? 4 : 3.2) + '"><title>' + escapeHtml(tip) + '</title></circle>';
        var num = Math.ceil(i / 2);
        if (i > 0 && num !== lastNum && (i === 1 || i === n || i % labelEvery === 1)) {
          svg += '<text class="eg-nums" x="' + X(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + num + '</text>';
          lastNum = num;
        }
      }
      var cur = clamp(an.viewPly, 0, n);
      svg += '<line class="eg-current" x1="' + X(cur).toFixed(1) + '" y1="' + (T - 6) + '" x2="' + X(cur).toFixed(1) + '" y2="' + (bottom + 4) + '"/>';
      var hitW = Math.max(6, plotW / Math.max(1, n));
      for (i = 0; i <= n; i++) {
        var x0 = clamp(X(i) - hitW / 2, L, W - R - hitW);
        svg += '<rect class="eg-hit" data-ply="' + i + '" x="' + x0.toFixed(1) + '" y="' + (T - 10) + '" width="' + hitW.toFixed(1) + '" height="' + (plotH + 20) + '"/>';
      }
      svg += '</svg>';
      graphEl.innerHTML = svg;
    }
    on(graphEl, 'click', function (e) {
      var hit = e.target.closest ? e.target.closest('.eg-hit') : null;
      if (!hit) return;
      setViewPly(parseInt(hit.getAttribute('data-ply'), 10));
    });

    /* ---- review summary ---- */
    function chipHtml(cls, count) {
      return '<span class="rs-chip cls-' + cls + (count ? '' : ' is-zero') + '"><i></i>' + CLASS_LABEL[cls] + ' ' + count + '</span>';
    }
    function renderSummary(rv) {
      if (!summaryEl) return;
      function sideCard(color) {
        var acc = rv.acc[color], counts = rv.counts[color], total = 0;
        var chips = CLASS_ORDER.map(function (k) { total += counts[k]; return chipHtml(k, counts[k]); }).join('');
        return '<div class="rs-card rs-side rs-' + (color === 'w' ? 'white' : 'black') + '">' +
          '<span class="rs-label">' + (color === 'w' ? 'White' : 'Black') + ' accuracy</span>' +
          (acc == null ? '<span class="rs-acc">\u2014</span><span class="rs-sub">No moves played by ' + (color === 'w' ? 'White' : 'Black') + '.</span>' :
            '<span class="rs-acc">' + acc.toFixed(1) + '<small>/100</small></span><div class="rs-counts">' + chips + '</div>') +
          '</div>';
      }
      var op = rv.opening || { row: null, plies: 0 };
      var openHtml;
      if (op.row) {
        openHtml = '<span class="rs-label">Opening</span><span class="rs-opening">' + escapeHtml(op.row[1]) + '</span>' +
          '<span class="rs-sub">' + escapeHtml(op.row[0]) + (op.plies > 0 ? ' \u00b7 deepest catalogue match, reached after ' + op.plies + ' ' + (op.plies === 1 ? 'ply' : 'plies') : ' \u00b7 this starting position is in the opening book') + '</span>';
      } else {
        openHtml = '<span class="rs-label">Opening</span><span class="rs-opening">No catalogued opening</span><span class="rs-sub">The game did not follow any of the 3,865 lines in the bundled book.</span>';
      }
      var turnHtml;
      if (rv.turning) {
        var tm = rv.moves[rv.turning.idx], tg = rv.grades[rv.turning.idx];
        turnHtml = '<span class="rs-label">Turning point</span><span class="rs-turn">' + escapeHtml(moveLabel(tm)) + ' \u2014 ' + CLASS_LABEL[tg.class] + '</span>' +
          '<span class="rs-sub">Biggest swing of the game. ' + escapeHtml(tg.text) + '</span>';
      } else {
        turnHtml = '<span class="rs-label">Turning point</span><span class="rs-turn">No major swing</span><span class="rs-sub">Neither side made an inaccuracy or worse \u2014 a clean game.</span>';
      }
      summaryEl.innerHTML = '<div class="rs-grid">' + sideCard('w') + sideCard('b') + '</div>' +
        '<div class="rs-grid"><div class="rs-card">' + openHtml + '</div><div class="rs-card">' + turnHtml + '</div></div>';
      summaryEl.hidden = false;
    }

    function clearReview() {
      an.review = null;
      an.moves.forEach(function (m) { m.grade = null; });
      if (summaryEl) { summaryEl.hidden = true; summaryEl.innerHTML = ''; }
      resetGraph();
      setStatus(progressEl, 'Play a few moves or import a game, then press Review game.', '');
      updateButtons();
    }

    function finalizeReview(rv) {
      var n = rv.moves.length, i;
      var accSum = { w: 0, b: 0 }, accCount = { w: 0, b: 0 };
      var counts = { w: {}, b: {} };
      CLASS_ORDER.forEach(function (k) { counts.w[k] = 0; counts.b[k] = 0; });
      var worst = null;
      rv.grades = [];
      for (i = 0; i < n; i++) {
        var m = rv.moves[i];
        var g = gradeMove(m, rv.evals[i], rv.evals[i + 1]);
        m.grade = g;
        rv.grades.push(g);
        accSum[m.color] += g.accuracy; accCount[m.color]++;
        counts[m.color][g.class]++;
        if (!worst || g.loss > worst.loss) worst = { idx: i, loss: g.loss };
      }
      rv.acc = { w: accCount.w ? accSum.w / accCount.w : null, b: accCount.b ? accSum.b / accCount.b : null };
      rv.counts = counts;
      rv.turning = (worst && worst.loss > 25) ? worst : null;
      rv.running = false;
      renderSummary(rv);
      renderMoves();
      resetGraph();
      renderGraphFor(rv);
      updateButtons();
      renderBoard(); renderStatusPill();
      var wa = rv.acc.w != null ? rv.acc.w.toFixed(1) : '\u2014', ba = rv.acc.b != null ? rv.acc.b.toFixed(1) : '\u2014';
      setStatus(progressEl, 'Review complete \u2014 White accuracy ' + wa + ', Black accuracy ' + ba + '. Click any move, graph point or use the left and right arrow keys to replay the game.', 'success');
      var curFen = fenAt(an.viewPly);
      if (an.cache[curFen] && !an.thinkingOpponent) applyEval(an.cache[curFen], curFen); else analyseCurrent({});
      showVerdictForPosition();
    }

    function runReview() {
      if (an.review && an.review.running) return;
      if (an.thinkingOpponent) { setStatus(progressEl, 'Wait for the engine opponent to finish its move, then run the review.', 'warn'); return; }
      if (!an.moves.length) { setStatus(progressEl, 'Play a few moves or import a game, then press Review game.', 'warn'); return; }
      var rv = { running: true, cancel: false, evals: [], grades: [], moves: an.moves.slice(), startFen: an.startFen, acc: { w: null, b: null }, counts: null, turning: null };
      rv.fens = [an.startFen].concat(rv.moves.map(function (m) { return m.fenAfter; }));
      rv.opening = detectGameOpening(an.startFen, rv.moves);
      an.review = rv;
      an.liveTicket++; // supersede any pending live search
      an.lastRes = null; an.lastResFen = '';
      an.selected = -1; an.legal = []; an.hint = null;
      if (summaryEl) { summaryEl.hidden = true; summaryEl.innerHTML = ''; }
      resetGraph();
      renderBoard(); renderStatusPill(); updateButtons();
      setEngineState('thinking', 'Reviewing\u2026');
      barEl.classList.add('is-thinking');

      var n = rv.moves.length;
      function step(i) {
        if (i > n) return Promise.resolve(true);
        if (rv.cancel) return Promise.resolve(false);
        if (i < n) setStatus(progressEl, 'Reviewing move ' + (i + 1) + ' of ' + n + ' \u2014 ' + rv.moves[i].san + '\u2026', '');
        else setStatus(progressEl, 'Finishing the review\u2026', '');
        var fen = rv.fens[i];
        return Engine.search(fen, { movetime: REVIEW_MOVETIME }).then(function (res) {
          rv.evals[i] = res;
          an.cache[fen] = res;
          if (rv.cancel) return false;
          return step(i + 1);
        });
      }
      step(0).then(function (finished) {
        if (finished && an.review === rv) { finalizeReview(rv); return; }
        rv.running = false;
        if (an.review === rv) clearReview();
        setStatus(progressEl, 'Review stopped \u2014 nothing was changed. Press Review game to try again.', 'warn');
        updateButtons(); renderBoard(); renderStatusPill();
        var curFen = fenAt(an.viewPly);
        if (an.cache[curFen] && !an.thinkingOpponent) applyEval(an.cache[curFen], curFen); else analyseCurrent({});
        showVerdictForPosition();
      }).catch(function (err) {
        rv.running = false;
        if (an.review === rv) clearReview();
        setStatus(progressEl, 'Review failed: ' + (err && err.message ? err.message : 'engine error') + '.', 'error');
        updateButtons(); renderBoard();
        analyseCurrent({});
      });
    }
    on(reviewBtn, 'click', runReview);
    on(cancelBtn, 'click', function () {
      if (an.review && an.review.running) {
        an.review.cancel = true;
        setStatus(progressEl, 'Stopping the review after the current search\u2026', 'warn');
      }
    });

    /* ---- PGN import / export ---- */
    function wrapHeader(v) { return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' '); }
    function buildPgnText() {
      var start = new E.Chess(an.startFen);
      var last = an.moves.length ? new E.Chess(an.moves[an.moves.length - 1].fenAfter) : start;
      var result = an.result || '*';
      if (an.resultAuto || !result) {
        if (last.isCheckmate()) result = last.turn === 'w' ? '0-1' : '1-0';
        else if (last.isStalemate()) result = '1/2-1/2';
        else result = '*';
      }
      var h = an.headers || {};
      var d = new Date();
      var date = d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
      var lines = [
        '[Event "' + wrapHeader(h.Event || 'Chess-O-Pedia Lab analysis') + '"]',
        '[Site "' + wrapHeader(h.Site || 'Chess-O-Pedia Lab') + '"]',
        '[Date "' + wrapHeader(h.Date || date) + '"]',
        '[Round "' + wrapHeader(h.Round || '-') + '"]',
        '[White "' + wrapHeader(h.White || 'White') + '"]',
        '[Black "' + wrapHeader(h.Black || 'Black') + '"]',
        '[Result "' + result + '"]'
      ];
      if (an.startFen !== START_FEN) { lines.push('[SetUp "1"]'); lines.push('[FEN "' + wrapHeader(an.startFen) + '"]'); }
      var body = '', num = start.fullmove || 1, turn = start.turn;
      an.moves.forEach(function (m, i) {
        if (turn === 'w') body += (body ? ' ' : '') + num + '.';
        else if (i === 0) body += (body ? ' ' : '') + num + '...';
        body += ' ' + m.san;
        if (turn === 'b') num++;
        turn = other(turn);
      });
      body += (body ? ' ' : '') + result;
      var wrapped = '', line = '';
      body.split(' ').forEach(function (tok) {
        if (line && (line + ' ' + tok).length > 78) { wrapped += (wrapped ? '\n' : '') + line; line = tok; }
        else line = line ? line + ' ' + tok : tok;
      });
      if (line) wrapped += (wrapped ? '\n' : '') + line;
      return lines.join('\n') + '\n\n' + wrapped + '\n';
    }

    function parsePgnText(text) {
      var src = String(text || '').replace(/\r\n?/g, '\n');
      var headers = {}, m;
      var headerRe = /\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/g;
      while ((m = headerRe.exec(src))) headers[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      var body = src.replace(headerRe, ' ');
      var prev;
      do { prev = body; body = body.replace(/\{[^{}]*\}/g, ' '); } while (body !== prev);
      body = body.replace(/;[^\n]*/g, ' ');
      do { prev = body; body = body.replace(/\([^()]*\)/g, ' '); } while (body !== prev);
      body = body.replace(/\$\d+/g, ' ');
      var result = '';
      var rm = body.match(/(1-0|0-1|1\/2-1\/2|\*)\s*$/);
      if (rm) result = rm[1];
      var tokens = [];
      body.split(/\s+/).forEach(function (tok) {
        if (!tok) return;
        tok = tok.replace(/^\d+\.(\.\.)?/, '').replace(/^\.+/, '');
        if (!tok || /^\d+\.*$/.test(tok)) return;
        if (tok === '1-0' || tok === '0-1' || tok === '1/2-1/2' || tok === '*' || tok === '1/2' || tok === 'e.p.' || tok === 'e.p') return;
        // Anything else must be a move: keeping unknown tokens means a typo is
        // reported ("move 4 (Qz9) is not legal") instead of silently skipped.
        tokens.push(tok);
      });
      var startFen = START_FEN;
      if (headers.FEN) {
        var fc;
        try { fc = new E.Chess(headers.FEN.trim()); }
        catch (err) { throw new Error('the FEN header is not a valid position (' + (err && err.message ? err.message : 'invalid FEN') + ')'); }
        startFen = fc.fen();
      }
      if (!tokens.length) throw new Error(headers.FEN ? 'no moves were found after the FEN header' : 'no moves were found');
      var c = new E.Chess(startFen), moves = [];
      for (var i = 0; i < tokens.length; i++) {
        var map = c.sanMap();
        var mv = map[E.normalizeSan(tokens[i])];
        if (!mv) throw new Error('move ' + (i + 1) + ' (\u201c' + tokens[i] + '\u201d) is not legal in this position');
        var rec = { uci: c.moveToUci(mv), san: c.san(mv), from: mv.from, to: mv.to, promotion: mv.promotion || '', color: c.turn, num: c.fullmove, fenBefore: c.fen(), fenAfter: '', grade: null };
        c.makeMove(mv);
        rec.fenAfter = c.fen();
        moves.push(rec);
      }
      return { headers: headers, startFen: startFen, moves: moves, result: result || headers.Result || '*', resultAuto: !result && !headers.Result };
    }

    function resetGameState(startFen, moves, headers, result, resultAuto) {
      cancelEngine();
      an.startFen = startFen;
      an.headers = headers || {};
      an.result = result || '*';
      an.resultAuto = !!resultAuto;
      an.moves = moves || [];
      an.viewPly = an.moves.length;
      an.selected = -1; an.legal = []; an.hint = null;
      if (an.review) clearReview(); else resetGraph();
      startedLive = true;
      resetEnginePanel();
      renderBoard(); renderStatusPill(); renderMoves(); updateButtons();
    }

    function startFromFen(fen, msg) {
      var c = new E.Chess(fen);
      resetGameState(c.fen(), [], {}, '', true);
      analyseCurrent({ force: false });
      setStatus(pgnStatusEl, msg || '', msg ? 'success' : '');
      goTab('analysis');
    }

    function startFromOpening(sans) {
      var line = E.lineToUci(START_FEN, sans);
      if (!line) return false;
      var moves = line.uci.map(function (uci, i) {
        var w = i % 2 === 0;
        return { uci: uci, san: line.sans[i], from: E.sqIndex(uci.slice(0, 2)), to: E.sqIndex(uci.slice(2, 4)), promotion: uci.length > 4 ? uci.charAt(4) : '', color: w ? 'w' : 'b', num: Math.floor(i / 2) + 1, fenBefore: line.fens[i], fenAfter: line.fens[i + 1], grade: null };
      });
      resetGameState(START_FEN, moves, {}, '', true);
      analyseCurrent({ force: false });
      setStatus(pgnStatusEl, '', '');
      goTab('analysis');
      return true;
    }

    on($('#an-import'), 'click', function () {
      try {
        var parsed = parsePgnText(pgnEl.value);
        resetGameState(parsed.startFen, parsed.moves, parsed.headers, parsed.result, parsed.resultAuto);
        analyseCurrent({});
        setStatus(pgnStatusEl, 'Imported ' + parsed.moves.length + ' ' + (parsed.moves.length === 1 ? 'ply' : 'plies') + ' from PGN. Press Review game to grade every move, or step through with the arrow keys.', 'success');
      } catch (err) {
        setStatus(pgnStatusEl, 'Could not import that PGN: ' + (err && err.message ? err.message : 'invalid PGN') + '.', 'error');
      }
    });
    on($('#an-demo'), 'click', function () {
      if (pgnEl) pgnEl.value = DEMO_PGN;
      try {
        var parsed = parsePgnText(DEMO_PGN);
        resetGameState(parsed.startFen, parsed.moves, parsed.headers, parsed.result, parsed.resultAuto);
        analyseCurrent({});
        setStatus(pgnStatusEl, 'Demo game loaded: the Blackburne Shilling trap ends in checkmate after 14 plies. Press Review game to grade every move.', 'success');
      } catch (err) {
        setStatus(pgnStatusEl, 'Could not load the demo: ' + (err && err.message ? err.message : 'invalid PGN') + '.', 'error');
      }
    });
    on($('#an-copy-pgn'), 'click', function () {
      var text = buildPgnText();
      copyText(text, function (ok) {
        setStatus(pgnStatusEl, ok ? 'Current game copied as PGN (' + an.moves.length + ' ' + (an.moves.length === 1 ? 'ply' : 'plies') + ').' : 'Copy was blocked by the browser. Open the PGN, select it and copy manually.', ok ? 'success' : 'warn');
      });
    });

    /* ---- keyboard stepping ---- */
    on(DOC, 'keydown', function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (currentTab !== 'analysis' || Promo.isOpen()) return;
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 'ArrowLeft' && an.viewPly > 0) { e.preventDefault(); setViewPly(an.viewPly - 1); }
      else if (e.key === 'ArrowRight' && an.viewPly < an.moves.length) { e.preventDefault(); setViewPly(an.viewPly + 1); }
    });

    /* ---- boot ---- */
    resetEnginePanel();
    renderBoard();
    renderStatusPill();
    renderMoves();
    updateButtons();
    resetGraph();
    showVerdictForPosition();

    var startedLive = false;
    return {
      startFromFen: startFromFen,
      startFromOpening: startFromOpening,
      whenShown: function () {
        if (startedLive) return;
        startedLive = true;
        analyseCurrent({});
      }
    };
  })();

  /* ----------------------------------------------------------------------
     Bundled opening index (3,865 named lines, CC0)
     ---------------------------------------------------------------------- */
  var OPEN = { ready: false, rows: [], byFen: {}, byUci: {} };
  function ensureOpeningIndex() {
    if (OPEN.ready) return OPEN;
    var data = window.CHOP_OPENINGS;
    OPEN.rows = (data && data.rows) || [];
    OPEN.byFen = {}; OPEN.byUci = {};
    OPEN.rows.forEach(function (row) {
      var fk = fenKey(row[4]);
      if (fk && !OPEN.byFen[fk]) OPEN.byFen[fk] = row;
      if (row[3]) OPEN.byUci[row[3]] = row;
    });
    OPEN.ready = true;
    return OPEN;
  }
  function openingAtFen(fen) {
    ensureOpeningIndex();
    return OPEN.byFen[fenKey(fen)] || null;
  }
  function detectGameOpening(startFen, moves) {
    ensureOpeningIndex();
    var bestRow = OPEN.byFen[fenKey(startFen)] || null, bestPlies = 0, ucis = [], i;
    for (i = 0; i < moves.length; i++) {
      ucis.push(moves[i].uci);
      var row = OPEN.byUci[ucis.join(' ')];
      if (row) { bestRow = row; bestPlies = i + 1; }
    }
    for (i = moves.length; i > bestPlies; i--) {
      var r = OPEN.byFen[fenKey(moves[i - 1].fenAfter)];
      if (r) { bestRow = r; bestPlies = i; break; }
    }
    return { row: bestRow, plies: bestPlies };
  }

  /* ----------------------------------------------------------------------
     Opening explorer — local catalogue + Lichess online statistics
     ---------------------------------------------------------------------- */
  var Explorer = (function () {
    var boardEl = $('#op-board');
    if (!boardEl) return { whenShown: function () {}, loadCatalogue: function () {} };
    var flipBtn = $('#op-flip'), startBtn = $('#op-start'), backBtn = $('#op-back'), fwdBtn = $('#op-forward');
    var lineEl = $('#op-line'), ecoEl = $('#op-opening-eco'), nameEl = $('#op-opening-name'), metaTitleEl = $('#op-opening-meta');
    var badgeEl = $('#op-source-badge'), gamesEl = $('#op-games'), totalLabelEl = $('#op-total-label'), scoreEl = $('#op-score');
    var barEl = $('#op-summary-bar'), pctsEl = $('#op-summary-pcts'), statsMetaEl = $('#op-stats-meta'), movesEl = $('#op-moves');
    var statusEl = $('#op-status'), retryEl = $('#op-retry'), tokenEl = $('#op-token'), tokenStateEl = $('#op-token-state');
    var speedEl = $('#op-speed'), ratingEl = $('#op-rating');
    var board = new LabBoard(boardEl, { onClick: onBoardClick });

    var op = { moves: [], ply: 0, flipped: false, selected: -1, legal: [], seq: 0, cache: {}, token: '', loaded: false, data: null, apiOpening: null, startFen: START_FEN };

    try { op.token = localStorage.getItem(TOKEN_KEY) || ''; } catch (err) { op.token = ''; }

    var STARTPOS_META = 'Pick a move from the online table or explore an opening from the catalogue below.';
    var START_TITLE = { eco: 'Start', name: 'Starting position', meta: STARTPOS_META };

    function readToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (err) { return ''; } }
    function writeToken(t) {
      try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); return true; }
      catch (err) { return false; }
    }

    function refreshTokenUI() {
      var has = !!op.token;
      if (tokenEl) tokenEl.value = op.token;
      if (speedEl) speedEl.disabled = !has;
      if (ratingEl) ratingEl.disabled = !has;
      if (tokenStateEl) tokenStateEl.textContent = has
        ? 'Community database unlocked: the token is stored only in this browser and sent only to explorer.lichess.org.'
        : 'Using the masters database (no token saved).';
    }

    function lineInfo() {
      var c = new E.Chess(START_FEN);
      var out = { uci: [], sans: [], fens: [c.fen()] };
      for (var i = 0; i < op.moves.length; i++) {
        var lm = c.legalMoves();
        var m = c.moveFromUci(op.moves[i].uci, lm);
        if (!m) break;
        out.uci.push(c.moveToUci(m));
        out.sans.push(c.san(m, lm));
        c.makeMove(m);
        out.fens.push(c.fen());
      }
      return out;
    }
    function currentFen() {
      var info = lineInfo();
      var p = clamp(op.ply, 0, info.fens.length - 1);
      return info.fens[p];
    }

    function renderBoard() {
      var info = lineInfo();
      var p = clamp(op.ply, 0, info.fens.length - 1);
      var c = new E.Chess(info.fens[p]);
      var targets = {};
      if (op.selected >= 0) op.legal.forEach(function (m) { targets[m.to] = { ep: !!m.ep }; });
      var movable = {};
      for (var i = 0; i < 64; i++) {
        var pc = c.board[i];
        if (pc && (pc === pc.toUpperCase() ? 'w' : 'b') === c.turn) movable[i] = true;
      }
      var last = null;
      if (p > 0) {
        var u = info.uci[p - 1] || '';
        last = { from: E.sqIndex(u.slice(0, 2)), to: E.sqIndex(u.slice(2, 4)) };
      }
      board.render({ board: c.board, selected: op.selected, targets: targets, last: last, check: c.inCheck(c.turn) ? c.kingSquare(c.turn) : -1, movable: movable, locked: false });
    }

    function renderLine() {
      if (!lineEl) return;
      var info = lineInfo();
      var html = '';
      info.sans.forEach(function (san, i) {
        var num = Math.floor(i / 2) + 1;
        html += '<button class="op-tok' + (i === op.ply - 1 ? ' is-current' : '') + '" type="button" data-ply="' + (i + 1) + '" title="Show the position after ' + escapeHtml(san) + '">' +
          (i % 2 === 0 ? '<span class="op-num">' + num + '.</span>' : '') + '<span>' + escapeHtml(san) + '</span></button>';
      });
      lineEl.innerHTML = html;
    }

    function renderControls() {
      if (flipBtn) { /* always enabled */ }
      if (startBtn) startBtn.disabled = op.ply === 0 && op.moves.length === 0;
      if (backBtn) backBtn.disabled = op.ply === 0;
      if (fwdBtn) fwdBtn.disabled = op.ply >= op.moves.length;
    }

    function updateOpeningTitle() {
      if (!ecoEl || !nameEl || !metaTitleEl) return;
      var info = lineInfo();
      var p = clamp(op.ply, 0, info.fens.length - 1);
      var row = openingAtFen(info.fens[p]);
      if (!row) {
        var key = info.uci.slice(0, p).join(' ');
        if (key && OPEN.byUci[key]) row = OPEN.byUci[key];
      }
      ecoEl.textContent = START_TITLE.eco; nameEl.textContent = START_TITLE.name; metaTitleEl.textContent = START_TITLE.meta;
      if (row) {
        ecoEl.textContent = row[0];
        nameEl.textContent = row[1];
        var plies = row[5], diff = plies - p;
        if (diff > 0) metaTitleEl.textContent = 'Bundled opening book \u00b7 you are ' + diff + ' ' + (diff === 1 ? 'ply' : 'plies') + ' before the end of this catalogue line (' + plies + ' plies).';
        else if (diff === 0) metaTitleEl.textContent = 'Bundled opening book \u00b7 exact catalogue position after ' + plies + ' ' + (plies === 1 ? 'ply' : 'plies') + '.';
        else metaTitleEl.textContent = 'Bundled opening book \u00b7 this line continues ' + (-diff) + ' ' + (diff === -1 ? 'ply' : 'plies') + ' beyond the catalogue entry (' + plies + ' plies).';
        return;
      }
      if (op.apiOpening && op.apiOpening.name) {
        ecoEl.textContent = op.apiOpening.eco || '\u2014';
        nameEl.textContent = op.apiOpening.name;
        metaTitleEl.textContent = 'Named by the Lichess explorer \u2014 not one of the 3,865 bundled catalogue lines.';
        return;
      }
      if (p === 0 && !op.moves.length) return; // starting position defaults
      ecoEl.textContent = 'New';
      nameEl.textContent = 'Uncatalogued position';
      metaTitleEl.textContent = 'This exact position is not one of the 3,865 bundled catalogue lines. Online results still work when there is an internet connection.';
    }

    function setBadge(state, text) {
      if (!badgeEl) return;
      badgeEl.setAttribute('data-state', state);
      badgeEl.textContent = text;
    }

    function setStatsEmpty(mainNote) {
      if (gamesEl) gamesEl.textContent = '\u2014';
      if (scoreEl) scoreEl.textContent = '\u2014';
      if (totalLabelEl) totalLabelEl.textContent = mainNote;
      if (barEl) {
        barEl.innerHTML = '<span class="sw" style="width:33.33%"></span><span class="sd" style="width:33.33%"></span><span class="sb" style="width:33.34%"></span>';
        barEl.setAttribute('aria-label', 'White wins, draws and Black wins: ' + mainNote);
      }
      if (pctsEl) pctsEl.innerHTML = '<span><i class="dot dot-w"></i>White \u2014</span><span><i class="dot dot-d"></i>Draw \u2014</span><span><i class="dot dot-b"></i>Black \u2014</span>';
    }

    function requestJson(url, headers) {
      return new Promise(function (resolve, reject) {
        if (typeof fetch !== 'function') { reject(new Error('fetch is not supported in this browser')); return; }
        var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = setTimeout(function () { if (ctrl) { try { ctrl.abort(); } catch (err) { /* ignore */ } } }, 12000);
        var opts = { method: 'GET', headers: headers || {}, cache: 'no-store' };
        if (ctrl) opts.signal = ctrl.signal;
        fetch(url, opts).then(function (res) {
          if (!res.ok) { var e = new Error('HTTP ' + res.status); e.status = res.status; throw e; }
          return res.json();
        }).then(function (json) {
          clearTimeout(timer);
          if (!json || typeof json.white !== 'number' || typeof json.black !== 'number') throw new Error('unexpected response');
          resolve(json);
        }, function (err) {
          clearTimeout(timer);
          reject(err);
        });
      });
    }

    function variantInfo() { return op.token ? 'lichess' : 'masters'; }
    function cacheKey(fen) { return variantInfo() + '|' + (op.token ? speedEl.value + '|' + ratingEl.value : '') + '|' + fenKey(fen); }
    function mastersUrl(fen) { return 'https://explorer.lichess.org/masters?fen=' + encodeURIComponent(fen) + '&moves=12&topGames=0'; }
    function communityUrl(fen) { return 'https://explorer.lichess.org/lichess?fen=' + encodeURIComponent(fen) + '&moves=12&topGames=0&variant=standard&speeds=' + encodeURIComponent(speedEl.value) + '&ratings=' + encodeURIComponent(ratingEl.value); }

    function showError() {
      op.data = null; op.apiOpening = null;
      setBadge('error', 'Offline');
      setStatsEmpty('Waiting for a connection');
      if (statsMetaEl) statsMetaEl.textContent = 'No response from explorer.lichess.org.';
      if (movesEl) movesEl.innerHTML = '<div class="op-empty">The online explorer could not be reached. Check your internet connection, then press Retry online lookup. The bundled catalogue below still works offline.</div>';
      setStatus(statusEl, 'Could not reach the online opening explorer (explorer.lichess.org). Offline? You can still browse all 3,865 catalogue lines and analyse positions locally.', 'error');
      if (retryEl) retryEl.hidden = false;
      updateOpeningTitle();
    }

    function setLoading() {
      op.data = null;
      setBadge('loading', 'Looking up\u2026');
      setStatsEmpty('Contacting the online explorer');
      if (gamesEl) gamesEl.textContent = '\u2026';
      if (scoreEl) scoreEl.textContent = '\u2026';
      if (statsMetaEl) statsMetaEl.textContent = 'Waiting for explorer.lichess.org\u2026';
      if (movesEl) movesEl.innerHTML = '<div class="op-empty">Looking up the most-played continuations\u2026</div>';
      setStatus(statusEl, '', '');
      if (retryEl) retryEl.hidden = true;
    }

    function applyData(entry) {
      var data = entry.data || {}, isCommunity = entry.source === 'community';
      op.data = data; op.apiOpening = data.opening || null;
      var w = data.white || 0, d = data.draws || 0, b = data.black || 0, total = w + d + b;
      var score = total ? (w + d / 2) / total * 100 : null;
      var moves = data.moves || [];
      if (gamesEl) gamesEl.textContent = fmtInt(total);
      if (scoreEl) scoreEl.textContent = score == null ? '\u2014' : score.toFixed(1) + '%';
      if (totalLabelEl) totalLabelEl.textContent = (isCommunity ? 'community games' : 'master games') + ' from this position';
      if (barEl) {
        barEl.innerHTML = stackHtml(w, d, b);
        barEl.setAttribute('aria-label', 'White wins ' + fmtPct(w, total) + ', draws ' + fmtPct(d, total) + ', Black wins ' + fmtPct(b, total));
      }
      if (pctsEl) pctsEl.innerHTML = '<span><i class="dot dot-w"></i>White ' + fmtPct(w, total) + '</span><span><i class="dot dot-d"></i>Draw ' + fmtPct(d, total) + '</span><span><i class="dot dot-b"></i>Black ' + fmtPct(b, total) + '</span>';
      var metaBits = [isCommunity ? 'Lichess community database' : 'Lichess masters database'];
      metaBits.push(moves.length + ' continuation' + (moves.length === 1 ? '' : 's'));
      if (isCommunity && speedEl.options[speedEl.selectedIndex]) metaBits.push(speedEl.options[speedEl.selectedIndex].text);
      if (data.opening && data.opening.name) metaBits.push(data.opening.eco + ' ' + data.opening.name);
      if (statsMetaEl) statsMetaEl.textContent = metaBits.join(' \u00b7 ');
      if (movesEl) {
        if (!moves.length) {
          var msg;
          if (total > 0) msg = 'No further games continue from this exact position \u2014 use Back to return to a position with continuations.';
          else if (isCommunity) msg = 'No community games from this exact position with these filters. Try Back, widen the time controls or ratings, or explore another line.';
          else msg = 'No master games from this exact position. Use Back to return to a position with games' + (op.token ? '.' : ', or add a Lichess API token under Online data source for the much larger community database.');
          movesEl.innerHTML = '<div class="op-empty">' + msg + '</div>';
        } else {
          var html = '';
          moves.forEach(function (m) {
            var mw = m.white || 0, md = m.draws || 0, mb = m.black || 0, mt = mw + md + mb;
            var mScore = mt ? (mw + md / 2) / mt * 100 : null;
            var opName = m.opening && m.opening.name ? m.opening.eco + ' ' + m.opening.name : m.san + ' continuation';
            var tip = opName + ' \u00b7 ' + fmtInt(mt) + ' ' + (mt === 1 ? 'game' : 'games') + (m.averageRating ? ' \u00b7 average rating ' + Math.round(m.averageRating) : '');
            html += '<button class="op-move-row" type="button" data-uci="' + escapeHtml(m.uci) + '" title="' + escapeHtml(tip) + '">' +
              '<span class="om-san">' + escapeHtml(m.san) + '</span>' +
              '<span class="om-main"><span class="om-top"><span class="om-games">' + fmtInt(mt) + ' ' + (mt === 1 ? 'game' : 'games') + '</span>' +
              '<span class="om-score">' + (mScore == null ? '\u2014' : mScore.toFixed(1) + '%') + '<small>White score</small></span></span>' +
              '<span class="stack-bar om-bar">' + stackHtml(mw, md, mb) + '</span></span>' +
              '<span class="om-go" aria-hidden="true">\u203a</span></button>';
          });
          movesEl.innerHTML = html;
        }
      }
      if (entry.note) {
        setBadge('fallback', 'Masters fallback');
        setStatus(statusEl, entry.note, 'warn');
      } else {
        setBadge('live', isCommunity ? 'Community live' : 'Masters live');
        setStatus(statusEl, '', '');
      }
      if (retryEl) retryEl.hidden = true;
      updateOpeningTitle();
    }

    function fetchExplorer(force) {
      var fen = currentFen();
      var key = cacheKey(fen);
      var seq = ++op.seq;
      if (!force && op.cache[key]) { applyData(op.cache[key]); return; }
      var useToken = !!op.token;
      op.apiOpening = null;
      updateOpeningTitle();
      setLoading();
      var req;
      if (useToken) {
        req = requestJson(communityUrl(fen), { 'Accept': 'application/json', 'Authorization': 'Bearer ' + op.token }).then(function (data) {
          if (seq !== op.seq) return;
          var entry = { data: data, source: 'community', note: '' };
          op.cache[key] = entry;
          applyData(entry);
        }, function (err) {
          if (seq !== op.seq) return null;
          var mkey = 'masters||' + fenKey(fen);
          var note = err && err.status === 401
            ? 'Community lookup was rejected (HTTP 401): the saved token is invalid, expired or lacks access. Showing the masters database instead.'
            : 'Community lookup failed (' + (err && err.message ? err.message : 'network error') + '). Showing the masters database instead.';
          if (!force && op.cache[mkey]) { var ce = op.cache[mkey]; if (!ce.note) ce.note = note; applyData(ce); return null; }
          setBadge('loading', 'Masters\u2026');
          return requestJson(mastersUrl(fen), { 'Accept': 'application/json' }).then(function (data2) {
            if (seq !== op.seq) return;
            var entry2 = { data: data2, source: 'masters', note: note };
            op.cache[mkey] = entry2;
            applyData(entry2);
          }, function () {
            if (seq === op.seq) showError();
          });
        });
      } else {
        req = requestJson(mastersUrl(fen), { 'Accept': 'application/json' }).then(function (data) {
          if (seq !== op.seq) return;
          var entry = { data: data, source: 'masters', note: '' };
          op.cache[key] = entry;
          applyData(entry);
        }, function () {
          if (seq === op.seq) showError();
        });
      }
      return req;
    }

    function onPositionChange() {
      op.ply = clamp(op.ply, 0, op.moves.length);
      op.selected = -1; op.legal = [];
      renderBoard(); renderLine(); renderControls(); updateOpeningTitle();
      fetchExplorer(false);
    }

    function setPly(p) {
      p = clamp(p, 0, op.moves.length);
      if (p === op.ply) return;
      op.ply = p;
      onPositionChange();
    }

    function exploreMove(uci) {
      var info = lineInfo();
      var p = clamp(op.ply, 0, info.fens.length - 1);
      var c = new E.Chess(info.fens[p]);
      var lm = c.legalMoves();
      var m = c.moveFromUci(uci, lm);
      if (!m) return;
      if (op.ply < op.moves.length) op.moves = op.moves.slice(0, op.ply);
      op.moves.push({ uci: c.moveToUci(m), san: c.san(m, lm) });
      op.ply = op.moves.length;
      onPositionChange();
    }

    function onBoardClick(sq) {
      var info = lineInfo();
      var p = clamp(op.ply, 0, info.fens.length - 1);
      var c = new E.Chess(info.fens[p]);
      if (op.selected >= 0) {
        var cands = op.legal.filter(function (m) { return m.to === sq; });
        if (cands.length) {
          if (cands.length === 1) { exploreMove(c.moveToUci(cands[0])); return; }
          var fen = info.fens[p];
          Promo.open(c.turn, function (piece) {
            var now = lineInfo();
            var np = clamp(op.ply, 0, now.fens.length - 1);
            if (now.fens[np] !== fen) return;
            for (var i = 0; i < cands.length; i++) {
              if (String(cands[i].promotion || '').toLowerCase() === piece) { exploreMove(c.moveToUci(cands[i])); return; }
            }
          });
          return;
        }
      }
      var pc = c.pieceAt(sq);
      if (pc && (pc === pc.toUpperCase() ? 'w' : 'b') === c.turn) {
        if (op.selected === sq) { op.selected = -1; op.legal = []; }
        else { op.selected = sq; op.legal = c.legalMoves().filter(function (m) { return m.from === sq; }); }
      } else {
        op.selected = -1; op.legal = [];
      }
      renderBoard();
    }

    function scrollToExplorer() {
      var target = $('#op-explorer');
      if (!target || !target.scrollIntoView) return;
      try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      catch (err) { target.scrollIntoView(); }
    }

    function loadCatalogue(row) {
      var ucis = String(row[3] || '').trim().split(/\s+/).filter(Boolean);
      op.moves = ucis.map(function (u) { return { uci: u }; });
      op.ply = op.moves.length;
      op.loaded = true;
      op.selected = -1; op.legal = [];
      onPositionChange();
      scrollToExplorer();
    }

    on(lineEl, 'click', function (e) {
      var btn = e.target.closest ? e.target.closest('.op-tok[data-ply]') : null;
      if (!btn) return;
      setPly(parseInt(btn.getAttribute('data-ply'), 10));
    });
    on(movesEl, 'click', function (e) {
      var row = e.target.closest ? e.target.closest('.op-move-row[data-uci]') : null;
      if (!row) return;
      exploreMove(row.getAttribute('data-uci'));
    });
    on(flipBtn, 'click', function () {
      op.flipped = !op.flipped;
      board.setFlipped(op.flipped);
      renderBoard();
    });
    on(startBtn, 'click', function () {
      if (op.ply === 0 && !op.moves.length) return;
      op.moves = []; op.ply = 0;
      onPositionChange();
    });
    on(backBtn, 'click', function () { setPly(op.ply - 1); });
    on(fwdBtn, 'click', function () { setPly(op.ply + 1); });
    on($('#op-analyse'), 'click', function () {
      var info = lineInfo();
      var p = clamp(op.ply, 0, info.sans.length);
      Analysis.startFromOpening(info.sans.slice(0, p));
    });
    on($('#op-edit'), 'click', function () {
      if (Editor.loadFen(currentFen(), 'Position loaded from the Opening Explorer. Edit it freely, then analyse it.')) goTab('editor');
    });

    on($('#op-token-save'), 'click', function () {
      var t = (tokenEl.value || '').trim();
      if (!t) {
        setStatus(statusEl, 'Paste a Lichess API token first, or press Clear token to keep using the masters database.', 'warn');
        return;
      }
      if (/\s/.test(t)) {
        setStatus(statusEl, 'That token contains spaces \u2014 paste it exactly as Lichess shows it (one continuous string).', 'warn');
        return;
      }
      op.token = t;
      var stored = writeToken(t);
      refreshTokenUI();
      fetchExplorer(true);
    });
    on($('#op-token-clear'), 'click', function () {
      op.token = '';
      var stored = writeToken('');
      refreshTokenUI();
      fetchExplorer(true);
      setStatus(statusEl, stored ? 'Token cleared. Using the masters database again.' : 'Token cleared for this visit. Using the masters database again.', 'success');
    });
    on(speedEl, 'change', function () { if (op.token) fetchExplorer(true); });
    on(ratingEl, 'change', function () { if (op.token) fetchExplorer(true); });
    on(retryEl, 'click', function () { fetchExplorer(true); });

    refreshTokenUI();
    renderBoard();
    renderLine();
    renderControls();

    return {
      whenShown: function () {
        if (op.loaded) return;
        op.loaded = true;
        onPositionChange();
      },
      loadCatalogue: loadCatalogue,
      currentFen: currentFen
    };
  })();

  /* ----------------------------------------------------------------------
     Opening catalogue — search, filter, sort and paginate 3,865 lines
     ---------------------------------------------------------------------- */
  var Catalogue = (function () {
    var listEl = $('#catalog-list');
    if (!listEl) return;
    var emptyEl = $('#catalog-empty'), prevEl = $('#catalog-prev'), nextEl = $('#catalog-next'), pageEl = $('#catalog-page-info'), totalTag = $('#catalog-total-tag');
    var searchEl = $('#catalog-search'), ecoEl = $('#catalog-eco'), sortEl = $('#catalog-sort'), quickEl = $('#catalog-quick');
    var PAGE = 12;
    var cat = { q: '', eco: 'ALL', sort: 'eco', page: 1 };
    var ready = false, rows = [], entries = [];

    function fold(s) {
      s = String(s == null ? '' : s);
      if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return s.toLowerCase().replace(/['\u2019]/g, '');
    }
    function normQuery(q) {
      return fold(q).replace(/\d+\.+/g, ' ').replace(/[^a-z0-9=+\- ]+/g, ' ').replace(/\s+/g, ' ').trim();
    }
    function fmtMoves(pgn) {
      var t = String(pgn || '').trim().split(/\s+/).filter(Boolean), out = [];
      for (var i = 0; i < t.length; i++) { if (i % 2 === 0) out.push((i / 2 + 1) + '.'); out.push(t[i]); }
      return out.join(' ');
    }
    function init() {
      if (ready) return;
      var data = window.CHOP_OPENINGS;
      rows = (data && data.rows) || [];
      entries = rows.map(function (row, i) {
        var moves = String(row[2] || '').toLowerCase().split(/\s+/).filter(Boolean);
        return {
          row: row, idx: i, hay: fold(row[0] + ' ' + row[1]), eco: row[0], plies: row[5], foldedName: fold(row[1]),
          movesJoined: ' ' + moves.join(' ') + ' '
        };
      });
      ready = true;
      sortEntries();
    }
    // A token that looks like a chess move (e4, Nf3, exd5, O-O, e8=Q+) is matched
    // against whole moves in the line; everything else is matched against ECO + name.
    var MOVE_TOKEN = /^(?:[kqrbn]?[a-h]?[1-8]?x?[a-h][1-8](?:=[qrbn])?[+#]?|o-o(?:-o)?[+#]?)$/;
    function tokenMatches(e, tok) {
      if (MOVE_TOKEN.test(tok)) return e.movesJoined.indexOf(' ' + tok + ' ') !== -1;
      return e.hay.indexOf(tok) !== -1;
    }
    function sortEntries() {
      if (cat.sort === 'name') entries.sort(function (a, b) { return a.foldedName.localeCompare(b.foldedName) || (a.eco < b.eco ? -1 : a.eco > b.eco ? 1 : 0); });
      else if (cat.sort === 'short') entries.sort(function (a, b) { return a.plies - b.plies || a.foldedName.localeCompare(b.foldedName); });
      else if (cat.sort === 'long') entries.sort(function (a, b) { return b.plies - a.plies || a.foldedName.localeCompare(b.foldedName); });
      else entries.sort(function (a, b) { return a.eco < b.eco ? -1 : a.eco > b.eco ? 1 : (a.foldedName.localeCompare(b.foldedName) || 0); });
    }
    function filtered() {
      var tokens = normQuery(cat.q).split(' ').filter(Boolean);
      var allMoves = tokens.length > 0 && tokens.every(function (t) { return MOVE_TOKEN.test(t); });
      var seq = allMoves ? ' ' + tokens.join(' ') + ' ' : '';
      return entries.filter(function (e) {
        if (cat.eco !== 'ALL' && e.eco.charAt(0) !== cat.eco) return false;
        if (allMoves) return e.movesJoined.indexOf(seq) !== -1;
        for (var i = 0; i < tokens.length; i++) if (!tokenMatches(e, tokens[i])) return false;
        return true;
      });
    }
    function rowHtml(e) {
      var r = e.row, name = escapeHtml(r[1]);
      return '<div class="cat-row">' +
        '<span class="cat-eco">' + escapeHtml(r[0]) + '</span>' +
        '<span class="cat-name"><button class="cat-name-btn" type="button" data-explore="' + e.idx + '" title="Explore ' + name + ' on the board">' + name + '</button>' +
        '<span class="cat-plies">' + r[5] + ' ' + (r[5] === 1 ? 'ply' : 'plies') + '</span></span>' +
        '<span class="cat-moves">' + escapeHtml(fmtMoves(r[2])) + '</span>' +
        '<button class="btn btn-ghost btn-sm cat-explore" type="button" data-explore="' + e.idx + '" aria-label="Explore ' + name + '">Explore</button>' +
        '</div>';
    }
    function render() {
      init();
      if (!rows.length) {
        listEl.innerHTML = '';
        if (emptyEl) { emptyEl.hidden = false; emptyEl.textContent = 'The bundled opening catalogue could not be loaded (openings-data.js is missing or blocked). Online lookup on the board above still works.'; }
        if (pageEl) pageEl.textContent = 'Catalogue unavailable';
        if (totalTag) totalTag.textContent = 'Not loaded';
        if (prevEl) prevEl.disabled = true;
        if (nextEl) nextEl.disabled = true;
        return;
      }
      var list = filtered();
      var pages = Math.max(1, Math.ceil(list.length / PAGE));
      cat.page = clamp(cat.page, 1, pages);
      var start = (cat.page - 1) * PAGE, slice = list.slice(start, start + PAGE);
      if (!list.length) {
        listEl.innerHTML = '';
        if (emptyEl) { emptyEl.hidden = false; emptyEl.textContent = 'No openings match that search. Try a shorter phrase, a different spelling, or reset the ECO filter.'; }
        if (pageEl) pageEl.textContent = 'No matches';
      } else {
        if (emptyEl) emptyEl.hidden = true;
        listEl.innerHTML = slice.map(rowHtml).join('');
        if (pageEl) pageEl.textContent = 'Page ' + cat.page + ' of ' + pages + ' \u00b7 showing ' + (start + 1) + '\u2013' + (start + slice.length) + ' of ' + fmtInt(list.length);
      }
      if (totalTag) totalTag.textContent = list.length === entries.length ? fmtInt(entries.length) + ' openings' : fmtInt(list.length) + ' of ' + fmtInt(entries.length) + ' openings';
      if (prevEl) prevEl.disabled = cat.page <= 1;
      if (nextEl) nextEl.disabled = cat.page >= pages || !list.length;
      if (quickEl) {
        $$('.quick-chip[data-query]', quickEl).forEach(function (ch) {
          ch.classList.toggle('is-active', cat.q.trim() !== '' && fold(ch.getAttribute('data-query')) === normQuery(cat.q));
        });
      }
    }

    on(searchEl, 'input', function () { cat.q = searchEl.value || ''; cat.page = 1; render(); });
    on(ecoEl, 'change', function () { cat.eco = ecoEl.value; cat.page = 1; render(); });
    on(sortEl, 'change', function () { init(); cat.sort = sortEl.value; sortEntries(); cat.page = 1; render(); });
    on(quickEl, 'click', function (e) {
      var chip = e.target.closest ? e.target.closest('.quick-chip[data-query]') : null;
      if (!chip) return;
      var q = chip.getAttribute('data-query');
      if (searchEl) searchEl.value = q;
      cat.q = q;
      if (ecoEl) { ecoEl.value = 'ALL'; cat.eco = 'ALL'; }
      cat.page = 1;
      render();
    });
    on(listEl, 'click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-explore]') : null;
      if (!btn) return;
      var row = rows[parseInt(btn.getAttribute('data-explore'), 10)];
      if (row) Explorer.loadCatalogue(row);
    });
    on(prevEl, 'click', function () { if (cat.page > 1) { cat.page--; render(); } });
    on(nextEl, 'click', function () { cat.page++; render(); });

    render();
  })();

  /* ----------------------------------------------------------------------
     Tabs, hash routing and boot
     ---------------------------------------------------------------------- */
  var visited = { editor: true, analysis: false, openings: false };
  var currentTab = 'editor';
  var tabsWrap = $('#lab-tabs-wrap');
  var tabsEl = $('.lab-tabs');

  function parseHash() {
    var h = (location.hash || '').replace(/^#\/?/, '').toLowerCase();
    return TABS.indexOf(h) >= 0 ? h : '';
  }
  function goTab(name, opts) {
    opts = opts || {};
    if (TABS.indexOf(name) === -1) name = 'editor';
    currentTab = name;
    $$('.lab-tab[data-tab]').forEach(function (tab) {
      var active = tab.getAttribute('data-tab') === name;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      var panel = $('#panel-' + tab.getAttribute('data-tab'));
      if (panel) { panel.hidden = !active; panel.classList.toggle('is-active', active); }
    });
    if (!opts.initial) {
      try { history.replaceState(null, '', '#' + name); } catch (err) { /* some file:// setups restrict history */ }
    }
    if (name === 'analysis' && !visited.analysis) { visited.analysis = true; Analysis.whenShown(); }
    if (name === 'openings' && !visited.openings) { visited.openings = true; Explorer.whenShown(); }
    if (opts.scroll && tabsWrap && tabsWrap.scrollIntoView) {
      try { tabsWrap.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      catch (err) { tabsWrap.scrollIntoView(); }
    }
  }

  on(DOC, 'click', function (e) {
    var tab = e.target.closest ? e.target.closest('.lab-tab[data-tab]') : null;
    if (tab) { goTab(tab.getAttribute('data-tab')); return; }
    var jump = e.target.closest ? e.target.closest('[data-goto-tab]') : null;
    if (jump) { goTab(jump.getAttribute('data-goto-tab'), { scroll: true }); }
  });
  on(tabsEl, 'keydown', function (e) {
    var idx = TABS.indexOf(currentTab), next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (idx + TABS.length - 1) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    goTab(TABS[next]);
    var el = $('.lab-tab[data-tab="' + TABS[next] + '"]', tabsEl);
    if (el) el.focus();
  });
  on(window, 'hashchange', function () {
    var h = parseHash();
    if (h && h !== currentTab) goTab(h, { initial: true });
  });

  ensureOpeningIndex();
  goTab(parseHash() || 'editor', { initial: true });
})();
