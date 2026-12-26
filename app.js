/* ==========================================================================
   Chess-O-Pedia — shared behaviour
   - Theme, navigation, scroll effects, reveal animations
   - Progress store (localStorage)
   - Compact chess engine + click / drag chessboard (no external libraries)
   - Quiz engine, board challenges and chapter lab widgets
   ========================================================================== */
(function () {
  'use strict';

  var DOC = document;
  var STORE_KEY = 'chessopedia-v1';
  var THEME_KEY = 'chessopedia-theme';
  var FILES = 'abcdefgh';
  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  var GLYPHS = { k: '\u265A', q: '\u265B', r: '\u265C', b: '\u265D', n: '\u265E', p: '\u265F' };
  var PIECE_NAMES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  var KNIGHT_DELTAS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  var KING_DELTAS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  var BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  var ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  function $(sel, root) { return (root || DOC).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || DOC).querySelectorAll(sel)); }
  function on(el, ev, fn, opts) { if (el) el.addEventListener(ev, fn, opts); }
  function inB(n) { return n >= 0 && n < 8; }
  function isWhite(p) { return !!p && p === p.toUpperCase(); }
  function colorOf(p) { return p ? (isWhite(p) ? 'w' : 'b') : null; }
  function sqToRC(sq) { return [8 - Number(sq[1]), FILES.indexOf(sq[0])]; }
  function rcToSq(r, c) { return FILES[c] + (8 - r); }
  function slugify(text) {
    return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  }

  /* ----------------------------------------------------------------------
     Progress store
     ---------------------------------------------------------------------- */
  function readStore() {
    try {
      var raw = JSON.parse(window.localStorage.getItem(STORE_KEY) || '{}') || {};
      return {
        completed: raw.completed || {},
        visited: raw.visited || {},
        quiz: raw.quiz || {},
        puzzle: raw.puzzle || {}
      };
    } catch (err) {
      return { completed: {}, visited: {}, quiz: {}, puzzle: {} };
    }
  }
  var store = readStore();
  function persist() {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (err) { /* storage unavailable */ }
    applyProgressUI();
  }

  function applyProgressUI() {
    var TOTAL = 7;
    var done = Object.keys(store.completed).filter(function (k) { return store.completed[k]; }).length;
    $$('[data-header-progress]').forEach(function (el) {
      el.textContent = done + '/' + TOTAL;
      el.classList.toggle('is-complete', done === TOTAL);
    });
    $$('[data-progress-pill]').forEach(function (el) {
      el.setAttribute('aria-label', done + ' of ' + TOTAL + ' chapters completed');
    });
    $$('[data-step]').forEach(function (el) {
      el.classList.toggle('is-done', !!store.completed[el.dataset.step]);
    });
    $$('[data-chapter-card]').forEach(function (card) {
      var ch = card.dataset.chapterCard;
      var status = $('[data-ch-status]', card);
      var isDone = !!store.completed[ch];
      var q = store.quiz[ch];
      var p = !!store.puzzle[ch];
      var active = !isDone && (store.visited[ch] || p || (q && q.solved > 0));
      if (status) {
        status.textContent = isDone ? '\u2713 Completed' : active ? 'In progress' : 'Not started';
        status.dataset.state = isDone ? 'done' : active ? 'doing' : 'todo';
      }
      card.classList.toggle('is-done', isDone);
    });
    var ring = $('[data-journey-ring]');
    if (ring) {
      ring.style.setProperty('--pct', Math.round((done / TOTAL) * 100));
      var count = $('[data-journey-count]', ring);
      if (count) count.textContent = done + '/' + TOTAL;
    }
    var label = $('[data-journey-label]');
    if (label) {
      if (done === 0) label.textContent = 'No chapters completed yet \u2014 start with Chapter 1.';
      else if (done >= TOTAL) label.textContent = 'All seven chapters complete \u2014 you finished the path!';
      else {
        var next = 1;
        while (next <= TOTAL && store.completed[next]) next++;
        label.textContent = 'You\'re ' + done + ' of ' + TOTAL + ' through. Next up: Chapter ' + next + '.';
      }
    }
    $$('[data-quiz-badge]').forEach(function (badge) {
      var ch = badge.dataset.chapter;
      var q = store.quiz[ch];
      var total = badge.dataset.total || '?';
      if (q && q.solved > 0) {
        badge.textContent = q.solved + '/' + total;
        badge.classList.toggle('is-done', q.solved >= Number(total));
      } else {
        badge.textContent = '0/' + total;
        badge.classList.remove('is-done');
      }
    });
    $$('[data-puzzle-badge]').forEach(function (badge) {
      var ok = !!store.puzzle[badge.dataset.chapter];
      badge.textContent = ok ? 'Solved \u2713' : 'Not yet';
      badge.classList.toggle('is-done', ok);
    });
    $$('[data-complete-toggle]').forEach(function (btn) {
      var isDone = !!store.completed[btn.dataset.chapter];
      btn.classList.toggle('btn-primary', !isDone);
      btn.classList.toggle('btn-ghost', isDone);
      btn.setAttribute('aria-pressed', isDone ? 'true' : 'false');
      btn.textContent = isDone ? '\u2713 Chapter complete \u2014 undo' : 'Mark chapter complete';
    });
  }

  /* ----------------------------------------------------------------------
     Theme, header, scroll, reveal
     ---------------------------------------------------------------------- */
  function initTheme() {
    var root = DOC.documentElement;
    var btn = $('[data-theme-toggle]');
    function current() { return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
    function sync() {
      if (!btn) return;
      var dark = current() === 'dark';
      btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
      btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
      btn.title = dark ? 'Switch to light theme' : 'Switch to dark theme';
    }
    on(btn, 'click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { window.localStorage.setItem(THEME_KEY, next); } catch (err) { /* ignore */ }
      sync();
    });
    sync();
  }

  function initMenu() {
    var btn = $('[data-menu-toggle]');
    var nav = $('[data-mobile-nav]');
    if (!btn || !nav) return;
    var root = DOC.documentElement;
    var body = DOC.body;
    var isOpen = false;
    var savedY = 0;
    var savedPadRight = '';

    function lockPage() {
      savedY = window.scrollY || window.pageYOffset || 0;
      var gap = Math.max(0, window.innerWidth - root.clientWidth);
      savedPadRight = body.style.paddingRight;
      if (gap > 0) {
        body.style.paddingRight = gap + 'px';
        root.style.setProperty('--menu-scrollbar', gap + 'px');
      }
      // Pinning the body at the current offset is the lock that holds for a
      // desktop mouse wheel, keyboard scrolling and iOS Safari touch alike.
      // (overflow: hidden on body alone does not stop the page here because
      // the layout also uses overflow-x: clip.) While open, the header switches
      // to position: fixed in CSS so it stays pinned above the drawer.
      body.style.position = 'fixed';
      body.style.top = (-savedY) + 'px';
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
      root.classList.add('menu-open');
    }

    function unlockPage() {
      root.classList.remove('menu-open');
      root.style.removeProperty('--menu-scrollbar');
      body.style.position = '';
      body.style.top = '';
      body.style.left = '';
      body.style.right = '';
      body.style.width = '';
      body.style.paddingRight = savedPadRight;
      savedPadRight = '';
      try { window.scrollTo({ top: savedY, left: 0, behavior: 'instant' }); }
      catch (err) { window.scrollTo(0, savedY); }
    }

    // While the drawer is open, wheel / touch scrolling is only allowed inside
    // the drawer itself (when it has content to scroll); it never reaches the
    // page behind it.
    function guardScroll(e) {
      if (!isOpen) return;
      var target = e.target;
      var insideDrawer = !!(target && target.closest && target.closest('[data-mobile-nav]'));
      if (insideDrawer && nav.scrollHeight > nav.clientHeight + 1) return;
      e.preventDefault();
    }

    function setOpen(open) {
      if (open === isOpen) return;
      isOpen = open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      if (open) {
        lockPage();
        nav.scrollTop = 0;
        nav.hidden = false;
        body.classList.add('menu-open');
      } else {
        nav.hidden = true;
        body.classList.remove('menu-open');
        unlockPage();
      }
    }
    on(btn, 'click', function () { setOpen(!isOpen); });
    on(nav, 'click', function (e) { if (e.target.closest('a')) setOpen(false); });
    on(DOC, 'keydown', function (e) {
      if (e.key === 'Escape' && isOpen) { setOpen(false); btn.focus(); }
    });
    on(DOC, 'wheel', guardScroll, { passive: false });
    on(DOC, 'touchmove', guardScroll, { passive: false });
  }

  function initScrollFx() {
    var header = $('[data-header]');
    var bar = $('[data-scroll-bar]');
    var ticking = false;
    function update() {
      ticking = false;
      var y = window.scrollY || window.pageYOffset || 0;
      if (header) header.classList.toggle('is-scrolled', y > 6);
      if (bar) {
        var max = DOC.documentElement.scrollHeight - window.innerHeight;
        var p = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
        bar.style.transform = 'scaleX(' + p + ')';
      }
    }
    function request() { if (!ticking) { ticking = true; window.requestAnimationFrame(update); } }
    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request);
    update();
  }

  function initReveal() {
    var items = $$('.reveal');
    if (!items.length) return;
    if (!('IntersectionObserver' in window)) { items.forEach(function (el) { el.classList.add('in-view'); }); return; }
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { entry.target.classList.add('in-view'); obs.unobserve(entry.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    items.forEach(function (el) { obs.observe(el); });
    // Safety net: never leave content hidden if the observer is delayed (printing, snapshots, unusual browsers).
    window.setTimeout(function () {
      items.forEach(function (el) { el.classList.add('in-view'); });
    }, 1800);
  }

  function initMisc() {
    $$('[data-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });
  }

  /* ----------------------------------------------------------------------
     Chess engine (compact, enough for lessons & puzzles)
     ---------------------------------------------------------------------- */
  function Chess(fen) {
    this.board = [];
    this.turn = 'w';
    this.castling = '';
    this.ep = null;
    this.halfmove = 0;
    this.fullmove = 1;
    this.load(fen || START_FEN);
  }

  Chess.prototype.load = function (fen) {
    var parts = String(fen).trim().split(/\s+/);
    var board = [];
    for (var r = 0; r < 8; r++) board.push(['', '', '', '', '', '', '', '']);
    parts[0].split('/').forEach(function (row, r) {
      var c = 0;
      for (var i = 0; i < row.length; i++) {
        var ch = row[i];
        if (ch >= '1' && ch <= '8') c += Number(ch);
        else { board[r][c] = ch; c++; }
      }
    });
    this.board = board;
    this.turn = parts[1] === 'b' ? 'b' : 'w';
    this.castling = parts[2] && parts[2] !== '-' ? parts[2] : '';
    this.ep = parts[3] && parts[3] !== '-' ? parts[3] : null;
    this.halfmove = Number(parts[4] || 0);
    this.fullmove = Number(parts[5] || 1);
  };

  Chess.prototype.fen = function () {
    var rows = [];
    for (var r = 0; r < 8; r++) {
      var s = '', empty = 0;
      for (var c = 0; c < 8; c++) {
        var p = this.board[r][c];
        if (!p) empty++;
        else { if (empty) { s += empty; empty = 0; } s += p; }
      }
      if (empty) s += empty;
      rows.push(s);
    }
    return [rows.join('/'), this.turn, this.castling || '-', this.ep || '-', this.halfmove, this.fullmove].join(' ');
  };

  Chess.prototype.clone = function () { return new Chess(this.fen()); };
  Chess.prototype.pieceAt = function (sq) { var rc = sqToRC(sq); return this.board[rc[0]][rc[1]]; };

  Chess.prototype.kingSquare = function (color) {
    var target = color === 'w' ? 'K' : 'k';
    for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) if (this.board[r][c] === target) return rcToSq(r, c);
    return null;
  };

  Chess.prototype.isAttacked = function (r, c, by) {
    var self = this, i, dc, dr, rr, cc, p, d;
    var pawnDir = by === 'w' ? 1 : -1;
    for (i = 0; i < 2; i++) {
      dc = i === 0 ? -1 : 1; rr = r + pawnDir; cc = c + dc;
      if (inB(rr) && inB(cc) && this.board[rr][cc] === (by === 'w' ? 'P' : 'p')) return true;
    }
    for (i = 0; i < KNIGHT_DELTAS.length; i++) {
      rr = r + KNIGHT_DELTAS[i][0]; cc = c + KNIGHT_DELTAS[i][1];
      if (inB(rr) && inB(cc) && this.board[rr][cc] === (by === 'w' ? 'N' : 'n')) return true;
    }
    for (i = 0; i < KING_DELTAS.length; i++) {
      rr = r + KING_DELTAS[i][0]; cc = c + KING_DELTAS[i][1];
      if (inB(rr) && inB(cc) && this.board[rr][cc] === (by === 'w' ? 'K' : 'k')) return true;
    }
    function scan(dirs, kinds) {
      for (var k = 0; k < dirs.length; k++) {
        var r2 = r + dirs[k][0], c2 = c + dirs[k][1];
        while (inB(r2) && inB(c2)) {
          p = self.board[r2][c2];
          if (p) {
            if (colorOf(p) === by && kinds.indexOf(p.toLowerCase()) !== -1) return true;
            break;
          }
          r2 += dirs[k][0]; c2 += dirs[k][1];
        }
      }
      return false;
    }
    if (scan(BISHOP_DIRS, ['b', 'q'])) return true;
    if (scan(ROOK_DIRS, ['r', 'q'])) return true;
    return false;
  };

  Chess.prototype.inCheck = function (color) {
    var ks = this.kingSquare(color);
    if (!ks) return false;
    var rc = sqToRC(ks);
    return this.isAttacked(rc[0], rc[1], color === 'w' ? 'b' : 'w');
  };

  Chess.prototype.pseudoMoves = function (color, onlyFrom) {
    var self = this;
    color = color || this.turn;
    var moves = [];
    var enemy = color === 'w' ? 'b' : 'w';
    var pawnDir = color === 'w' ? -1 : 1;
    var startRank = color === 'w' ? 6 : 1;
    var promoRank = color === 'w' ? 0 : 7;

    function add(from, to, extra) {
      var m = { from: from, to: to, piece: self.pieceAt(from) };
      if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) m[k] = extra[k];
      moves.push(m);
    }
    function slide(r, c, dirs, from) {
      for (var d = 0; d < dirs.length; d++) {
        var rr = r + dirs[d][0], cc = c + dirs[d][1];
        while (inB(rr) && inB(cc)) {
          var target = self.board[rr][cc], to = rcToSq(rr, cc);
          if (!target) add(from, to);
          else { if (colorOf(target) === enemy) add(from, to, { capture: target }); break; }
          rr += dirs[d][0]; cc += dirs[d][1];
        }
      }
    }

    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var p = this.board[r][c];
        if (!p || colorOf(p) !== color) continue;
        var from = rcToSq(r, c);
        if (onlyFrom && from !== onlyFrom) continue;
        var type = p.toLowerCase();
        var i, rr, cc, target, to;

        if (type === 'p') {
          var r1 = r + pawnDir;
          if (inB(r1) && !this.board[r1][c]) {
            if (r1 === promoRank) { var promo = ['q', 'r', 'b', 'n']; for (i = 0; i < promo.length; i++) add(from, rcToSq(r1, c), { promotion: promo[i] }); }
            else add(from, rcToSq(r1, c));
            var r2 = r + 2 * pawnDir;
            if (r === startRank && !this.board[r2][c]) add(from, rcToSq(r2, c), { double: true });
          }
          for (i = -1; i <= 1; i += 2) {
            rr = r + pawnDir; cc = c + i;
            if (!inB(rr) || !inB(cc)) continue;
            target = this.board[rr][cc]; to = rcToSq(rr, cc);
            if (target && colorOf(target) === enemy) {
              if (rr === promoRank) { var pr = ['q', 'r', 'b', 'n']; for (var j = 0; j < pr.length; j++) add(from, to, { promotion: pr[j], capture: target }); }
              else add(from, to, { capture: target });
            } else if (!target && this.ep === to) {
              add(from, to, { ep: true, capture: this.board[r][cc] });
            }
          }
        } else if (type === 'n') {
          for (i = 0; i < KNIGHT_DELTAS.length; i++) {
            rr = r + KNIGHT_DELTAS[i][0]; cc = c + KNIGHT_DELTAS[i][1];
            if (!inB(rr) || !inB(cc)) continue;
            target = this.board[rr][cc];
            if (!target) add(from, rcToSq(rr, cc));
            else if (colorOf(target) === enemy) add(from, rcToSq(rr, cc), { capture: target });
          }
        } else if (type === 'b') {
          slide(r, c, BISHOP_DIRS, from);
        } else if (type === 'r') {
          slide(r, c, ROOK_DIRS, from);
        } else if (type === 'q') {
          slide(r, c, BISHOP_DIRS, from);
          slide(r, c, ROOK_DIRS, from);
        } else if (type === 'k') {
          for (i = 0; i < KING_DELTAS.length; i++) {
            rr = r + KING_DELTAS[i][0]; cc = c + KING_DELTAS[i][1];
            if (!inB(rr) || !inB(cc)) continue;
            target = this.board[rr][cc];
            if (!target) add(from, rcToSq(rr, cc));
            else if (colorOf(target) === enemy) add(from, rcToSq(rr, cc), { capture: target });
          }
          var rank = color === 'w' ? 7 : 0;
          if (r === rank && c === 4 && !this.inCheck(color)) {
            var rook = color === 'w' ? 'R' : 'r';
            if (this.castling.indexOf(color === 'w' ? 'K' : 'k') !== -1 && !this.board[rank][5] && !this.board[rank][6] && this.board[rank][7] === rook) {
              if (!this.isAttacked(rank, 5, enemy) && !this.isAttacked(rank, 6, enemy)) add(from, rcToSq(rank, 6), { castle: 'k' });
            }
            if (this.castling.indexOf(color === 'w' ? 'Q' : 'q') !== -1 && !this.board[rank][1] && !this.board[rank][2] && !this.board[rank][3] && this.board[rank][0] === rook) {
              if (!this.isAttacked(rank, 3, enemy) && !this.isAttacked(rank, 2, enemy)) add(from, rcToSq(rank, 2), { castle: 'q' });
            }
          }
        }
      }
    }
    return moves;
  };

  Chess.prototype.makeMove = function (move, options) {
    if (!move) return null;
    var skipSan = !!(options && options.skipSan);
    var from = move.from, to = move.to;
    if (!from || !to) return null;
    var frc = sqToRC(from), trc = sqToRC(to);
    var fr = frc[0], fc = frc[1], tr = trc[0], tc = trc[1];
    var piece = this.board[fr][fc];
    if (!piece) return null;
    var color = colorOf(piece), type = piece.toLowerCase();
    var candidates = this.pseudoMoves(color, from).filter(function (m) { return m.to === to; });
    if (!candidates.length) return null;
    var candidate = candidates[0];
    if (move.promotion) {
      for (var i = 0; i < candidates.length; i++) if (candidates[i].promotion === move.promotion) { candidate = candidates[i]; break; }
    }
    var others = [];
    if (type !== 'p' && type !== 'k' && !candidate.castle) {
      var all = this.pseudoMoves(color);
      for (var k = 0; k < all.length; k++) {
        if (all[k].to === to && all[k].from !== from && all[k].piece === piece) others.push(all[k]);
      }
    }
    var made = {
      from: from, to: to, piece: piece, color: color,
      captured: candidate.capture || null,
      promotion: candidate.promotion || null,
      castle: candidate.castle || null,
      ep: !!candidate.ep, double: !!candidate.double, others: others
    };
    if (made.ep) this.board[fr][tc] = '';
    this.board[fr][fc] = '';
    this.board[tr][tc] = made.promotion ? (color === 'w' ? made.promotion.toUpperCase() : made.promotion) : piece;
    if (made.castle === 'k') { this.board[fr][5] = this.board[fr][7]; this.board[fr][7] = ''; }
    if (made.castle === 'q') { this.board[fr][3] = this.board[fr][0]; this.board[fr][0] = ''; }

    var strip = function (self, ch) { if (self.castling.indexOf(ch) !== -1) self.castling = self.castling.replace(ch, ''); };
    if (type === 'k') { strip(this, color === 'w' ? 'K' : 'k'); strip(this, color === 'w' ? 'Q' : 'q'); }
    if (from === 'h1' || to === 'h1') strip(this, 'K');
    if (from === 'a1' || to === 'a1') strip(this, 'Q');
    if (from === 'h8' || to === 'h8') strip(this, 'k');
    if (from === 'a8' || to === 'a8') strip(this, 'q');

    this.ep = made.double ? rcToSq((fr + tr) / 2, fc) : null;
    this.halfmove = (type === 'p' || made.captured) ? 0 : this.halfmove + 1;
    if (color === 'b') this.fullmove++;
    this.turn = color === 'w' ? 'b' : 'w';
    made.san = skipSan ? '' : this.sanFor(made);
    return made;
  };

  Chess.prototype.sanFor = function (made) {
    var type = made.piece.toLowerCase();
    var san;
    if (made.castle === 'k') san = 'O-O';
    else if (made.castle === 'q') san = 'O-O-O';
    else if (type === 'p') {
      san = (made.captured ? FILES[sqToRC(made.from)[1]] + 'x' : '') + made.to;
      if (made.promotion) san += '=' + made.promotion.toUpperCase();
    } else {
      var dis = '';
      if (made.others && made.others.length) {
        var frc = sqToRC(made.from);
        var sameFile = made.others.some(function (m) { return sqToRC(m.from)[1] === frc[1]; });
        var sameRank = made.others.some(function (m) { return sqToRC(m.from)[0] === frc[0]; });
        if (!sameFile) dis = FILES[frc[1]];
        else if (!sameRank) dis = made.to[1];
        else dis = made.from;
      }
      san = type.toUpperCase() + dis + (made.captured ? 'x' : '') + made.to;
    }
    if (this.inCheck(this.turn)) san += this.hasAnyLegalMove(this.turn) ? '+' : '#';
    return san;
  };

  Chess.prototype.legalMoves = function (color, onlyFrom) {
    color = color || this.turn;
    var pseudo = this.pseudoMoves(color, onlyFrom);
    var out = [];
    for (var i = 0; i < pseudo.length; i++) {
      var m = pseudo[i];
      var test = this.clone();
      var made = test.makeMove({ from: m.from, to: m.to, promotion: m.promotion }, { skipSan: true });
      if (made && !test.inCheck(color)) out.push(m);
    }
    return out;
  };

  Chess.prototype.hasAnyLegalMove = function (color) {
    return this.legalMoves(color).length > 0;
  };
  Chess.prototype.isCheckmate = function () {
    return this.inCheck(this.turn) && !this.hasAnyLegalMove(this.turn);
  };
  Chess.prototype.isStalemate = function () {
    return !this.inCheck(this.turn) && !this.hasAnyLegalMove(this.turn);
  };

  function fenWithPiece(sq, pieceChar) {
    var rows = [];
    for (var r = 0; r < 8; r++) {
      var row = [], empty = 0, s = '';
      for (var c = 0; c < 8; c++) row.push('');
      rows.push(row);
    }
    var rc = sqToRC(sq);
    rows[rc[0]][rc[1]] = pieceChar;
    var out = rows.map(function (row) {
      var s = '', e = 0;
      row.forEach(function (p) { if (!p) e++; else { if (e) { s += e; e = 0; } s += p; } });
      if (e) s += e;
      return s;
    });
    return out.join('/') + ' w - - 0 1';
  }

  /* ----------------------------------------------------------------------
     Chessboard view (click-to-move + drag & drop)
     ---------------------------------------------------------------------- */
  function BoardView(el, options) {
    var opts = options || {};
    this.el = el;
    this.opts = {
      fen: opts.fen || START_FEN,
      interactive: opts.interactive !== false,
      selectable: opts.selectable || null,
      showTargets: opts.showTargets !== false,
      onMove: opts.onMove || null,
      afterMove: opts.afterMove || null,
      onSelect: opts.onSelect || null,
      highlight: opts.highlight || []
    };
    this.chess = new Chess(this.opts.fen);
    this.locked = false;
    this.selected = null;
    this.legal = [];
    this.lastMove = null;
    this.dragFrom = null;
    this.extraHighlights = {};
    (this.opts.highlight || []).forEach(function (sq) { this.extraHighlights[sq] = true; }, this);
    this.squares = {};
    this.el.classList.add('chessboard');
    this.el.setAttribute('role', 'grid');
    if (!this.opts.interactive) this.el.classList.add('is-static');
    this.build();
    this.bind();
    this.render();
  }

  BoardView.prototype.build = function () {
    this.el.textContent = '';
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var sq = rcToSq(r, c);
        var b = DOC.createElement('button');
        b.type = 'button';
        b.className = 'sq ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
        b.dataset.sq = sq;
        if (r === 7) b.dataset.file = FILES[c];
        if (c === 0) b.dataset.rank = String(8 - r);
        b.setAttribute('aria-label', sq);
        if (!this.opts.interactive) b.tabIndex = -1;
        this.squares[sq] = b;
        this.el.appendChild(b);
      }
    }
  };

  BoardView.prototype.bind = function () {
    var self = this;
    on(this.el, 'click', function (e) {
      var sqEl = e.target.closest ? e.target.closest('.sq') : null;
      if (!sqEl || !self.el.contains(sqEl)) return;
      self.handleSquare(sqEl.dataset.sq);
    });
    on(this.el, 'dragstart', function (e) {
      var sqEl = e.target.closest ? e.target.closest('.sq') : null;
      if (!sqEl) return;
      var sq = sqEl.dataset.sq;
      var piece = self.chess.pieceAt(sq);
      if (!self.canSelect(sq, piece)) { e.preventDefault(); return; }
      self.dragFrom = sq;
      self.selected = sq;
      self.legal = self.opts.showTargets === false ? [] : self.chess.legalMoves(colorOf(piece), sq);
      if (self.opts.onSelect) self.opts.onSelect(sq, piece, self.legal);
      // Render after the browser has captured the drag image so the dragged piece is not removed mid-drag.
      window.setTimeout(function () { self.render(); }, 0);
      try { e.dataTransfer.setData('text/plain', sq); e.dataTransfer.effectAllowed = 'move'; } catch (err) { /* ignore */ }
    });
    on(this.el, 'dragover', function (e) {
      var sqEl = e.target.closest ? e.target.closest('.sq') : null;
      if (!sqEl || !self.dragFrom) return;
      e.preventDefault();
      sqEl.classList.add('is-dragover');
    });
    on(this.el, 'dragleave', function (e) {
      var sqEl = e.target.closest ? e.target.closest('.sq') : null;
      if (sqEl) sqEl.classList.remove('is-dragover');
    });
    on(this.el, 'drop', function (e) {
      var sqEl = e.target.closest ? e.target.closest('.sq') : null;
      if (!sqEl) return;
      e.preventDefault();
      sqEl.classList.remove('is-dragover');
      var from = self.dragFrom;
      try { from = e.dataTransfer.getData('text/plain') || from; } catch (err) { /* ignore */ }
      self.dragFrom = null;
      if (from) self.attempt(from, sqEl.dataset.sq);
    });
    on(this.el, 'dragend', function () {
      self.dragFrom = null;
      $$('.is-dragover', self.el).forEach(function (n) { n.classList.remove('is-dragover'); });
    });
  };

  BoardView.prototype.render = function () {
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var sq = rcToSq(r, c);
        var el = this.squares[sq];
        var piece = this.chess.board[r][c];
        el.classList.remove('is-selected', 'is-target', 'is-capture', 'is-last-from', 'is-last-to', 'is-hl', 'is-dragover', 'draggable');
        if (this.selected === sq) el.classList.add('is-selected');
        if (this.lastMove) {
          if (this.lastMove.from === sq) el.classList.add('is-last-from');
          if (this.lastMove.to === sq) el.classList.add('is-last-to');
        }
        if (this.extraHighlights[sq]) el.classList.add('is-hl');
        var target = null;
        for (var i = 0; i < this.legal.length; i++) if (this.legal[i].to === sq) { target = this.legal[i]; break; }
        if (target) {
          el.classList.add('is-target');
          if (piece || target.ep) el.classList.add('is-capture');
        }
        el.textContent = '';
        if (piece) {
          var span = DOC.createElement('span');
          span.className = 'piece ' + (isWhite(piece) ? 'w' : 'b');
          span.textContent = GLYPHS[piece.toLowerCase()];
          span.setAttribute('aria-hidden', 'true');
          if (this.canSelect(sq, piece)) {
            el.classList.add('draggable');
            span.draggable = true;
          }
          el.appendChild(span);
          el.setAttribute('aria-label', sq + ', ' + (isWhite(piece) ? 'white ' : 'black ') + PIECE_NAMES[piece.toLowerCase()]);
        } else {
          el.setAttribute('aria-label', sq + ', empty');
        }
      }
    }
    this.el.classList.toggle('is-locked', this.locked);
  };

  BoardView.prototype.canSelect = function (sq, piece) {
    if (!this.opts.interactive || this.locked || !piece) return false;
    if (this.opts.selectable) return !!this.opts.selectable(sq, piece);
    return colorOf(piece) === this.chess.turn;
  };

  BoardView.prototype.select = function (sq) {
    var piece = this.chess.pieceAt(sq);
    if (!piece || !this.canSelect(sq, piece)) return false;
    this.selected = sq;
    this.legal = this.opts.showTargets === false ? [] : this.chess.legalMoves(colorOf(piece), sq);
    this.render();
    if (this.opts.onSelect) this.opts.onSelect(sq, piece, this.legal);
    return true;
  };

  BoardView.prototype.clearSelection = function () {
    if (this.selected || this.legal.length) {
      this.selected = null;
      this.legal = [];
      this.render();
    }
  };

  BoardView.prototype.handleSquare = function (sq) {
    if (this.locked || !this.opts.interactive) return;
    var piece = this.chess.pieceAt(sq);
    if (this.selected) {
      if (sq === this.selected) { this.clearSelection(); return; }
      if (this.legal.some(function (m) { return m.to === sq; })) { this.attempt(this.selected, sq); return; }
      if (piece && this.canSelect(sq, piece)) { this.select(sq); return; }
      this.clearSelection();
      return;
    }
    if (piece && this.canSelect(sq, piece)) this.select(sq);
  };

  BoardView.prototype.attempt = function (from, to) {
    if (this.locked || from === to) return null;
    var piece = this.chess.pieceAt(from);
    if (!piece) return null;
    var legalHere = this.chess.legalMoves(colorOf(piece), from);
    var move = null;
    for (var i = 0; i < legalHere.length; i++) if (legalHere[i].to === to) { move = legalHere[i]; break; }
    if (!move) {
      if (this.opts.onMove) this.opts.onMove(from, to, { legal: false, piece: piece });
      this.flash(to, 'bad');
      return null;
    }
    if (this.opts.onMove) {
      var verdict = this.opts.onMove(from, to, { legal: true, move: move, piece: piece });
      if (verdict === false) { this.flash(from, 'bad'); return null; }
    }
    var made = this.chess.makeMove({ from: from, to: to, promotion: move.promotion });
    if (!made) return null;
    this.lastMove = { from: from, to: to };
    this.selected = null;
    this.legal = [];
    this.render();
    if (this.opts.afterMove) this.opts.afterMove(made);
    return made;
  };

  BoardView.prototype.setPosition = function (fen) {
    this.chess.load(fen);
    this.lastMove = null;
    this.selected = null;
    this.legal = [];
    this.render();
  };
  BoardView.prototype.setLastMove = function (from, to) {
    this.lastMove = from ? { from: from, to: to } : null;
    this.render();
  };
  BoardView.prototype.setHighlights = function (list) {
    var map = {};
    (list || []).forEach(function (sq) { map[sq] = true; });
    this.extraHighlights = map;
    this.render();
  };
  BoardView.prototype.lock = function (value) {
    this.locked = !!value;
    if (this.locked) { this.selected = null; this.legal = []; }
    this.render();
  };
  BoardView.prototype.flash = function (sq, type) {
    var el = this.squares[sq];
    if (!el) return;
    var cls = type === 'good' ? 'is-good' : 'is-bad';
    el.classList.add(cls);
    window.setTimeout(function () { el.classList.remove(cls); }, 600);
  };

  /* ----------------------------------------------------------------------
     Board challenges (puzzles)
     ---------------------------------------------------------------------- */
  function initPuzzle(root) {
    var boardEl = $('[data-board]', root);
    if (!boardEl) return;
    var statusEl = $('[data-board-status]', root);
    var hintBtn = $('[data-board-hint]', root);
    var resetBtn = $('[data-board-reset]', root);
    var hintText = $('[data-board-hint-text]', root);
    var chapter = root.dataset.chapter || null;
    var mode = root.dataset.mode || 'move';
    var position = root.dataset.position;
    var fromSquare = root.dataset.from || null;
    var targetSquare = root.dataset.to || null;
    var acceptsAny = root.dataset.acceptAnyLegalMove === 'true';
    var side = root.dataset.side || (position.split(' ')[1] || 'w');
    var solved = false;
    var hintsUsed = 0;
    var hints = [root.dataset.boardHint1, root.dataset.boardHint2].filter(Boolean);

    function setStatus(message, state) {
      if (!statusEl) return;
      statusEl.textContent = message;
      statusEl.dataset.state = state || 'default';
    }

    var board = new BoardView(boardEl, {
      fen: position,
      selectable: function (sq, piece) {
        return !solved && colorOf(piece) === side && (!fromSquare || sq === fromSquare);
      },
      onMove: function (from, to, info) {
        if (!info.legal) { setStatus('That is not a legal move for this piece. Try another square.', 'error'); return false; }
        if (mode === 'mate') {
          var test = board.chess.clone();
          test.makeMove({ from: from, to: to, promotion: info.move.promotion }, { skipSan: true });
          if (test.isCheckmate()) return true;
          if (test.inCheck()) setStatus('Check \u2014 but not checkmate. Look for a move that leaves the king with no escape.', 'error');
          else setStatus('That is a legal move, but it is not mate in one. Try again.', 'error');
          return false;
        }
        if (acceptsAny) return true;
        if (from === fromSquare && to === targetSquare) return true;
        setStatus('That move is legal, but it does not meet the challenge. Try another move.', 'error');
        return false;
      },
      afterMove: function (made) {
        solved = true;
        board.lock(true);
        var msg;
        if (mode === 'mate') msg = root.dataset.successMessage || 'Checkmate!';
        else if (acceptsAny) msg = 'Good move! ' + made.san + ' is legal. The knight moved in an L-shape.';
        else msg = root.dataset.successMessage || ('Correct! ' + made.san + ' solves the challenge.');
        setStatus(msg, 'success');
        root.classList.add('is-solved');
        if (hintBtn) hintBtn.disabled = true;
        if (chapter) { store.puzzle[chapter] = true; persist(); }
      }
    });

    if (root.dataset.boardLabel) boardEl.setAttribute('aria-label', root.dataset.boardLabel);
    if (statusEl && root.dataset.initialMessage) setStatus(root.dataset.initialMessage, 'default');

    if (hintBtn) {
      if (!hints.length) hintBtn.hidden = true;
      on(hintBtn, 'click', function () {
        if (hintsUsed >= hints.length) return;
        if (hintText) hintText.textContent = hints[hintsUsed];
        hintsUsed++;
        hintBtn.textContent = hintsUsed < hints.length ? 'Show another hint' : 'Hints used';
        if (hintsUsed >= hints.length) hintBtn.disabled = true;
      });
    }
    on(resetBtn, 'click', function () {
      solved = false;
      hintsUsed = 0;
      board.lock(false);
      board.setPosition(position);
      if (hintBtn) { hintBtn.disabled = false; hintBtn.textContent = 'Hint'; }
      if (hintText) hintText.textContent = '';
      if (statusEl) setStatus(root.dataset.initialMessage || '', 'default');
      root.classList.remove('is-solved');
    });
  }

  /* ----------------------------------------------------------------------
     Knowledge check (quiz)
     ---------------------------------------------------------------------- */
  function initQuiz(root) {
    var chapter = root.dataset.chapter || '0';
    var cards = $$('[data-quiz-question]', root);
    if (!cards.length) return;
    var total = cards.length;
    var ring = $('[data-score-ring]', root) || $('[data-score-ring]');
    var scoreNum = ring ? $('[data-score-num]', ring) : null;
    var scoreTotal = ring ? $('[data-score-total]', ring) : null;
    var bar = $('[data-quiz-bar]', root);
    var summary = $('[data-quiz-summary]', root);
    var resetBtn = $('[data-quiz-reset]', root);
    var solved = {};
    var solvedCount = 0;

    if (scoreTotal) scoreTotal.textContent = String(total);

    function updateUI() {
      var pct = total ? Math.round((solvedCount / total) * 100) : 0;
      if (ring) ring.style.setProperty('--pct', pct);
      if (scoreNum) scoreNum.textContent = String(solvedCount);
      if (bar) {
        bar.style.width = pct + '%';
        bar.parentElement.setAttribute('aria-valuenow', String(pct));
      }
      root.classList.toggle('is-complete', solvedCount === total);
    }

    cards.forEach(function (card) {
      var options = $$('.q-option', card);
      var hintBtn = $('[data-quiz-hint]', card);
      var checkBtn = $('[data-quiz-check]', card);
      var hintText = $('[data-quiz-hint-text]', card);
      var feedback = $('[data-quiz-feedback]', card);
      var hints = [card.dataset.hint1, card.dataset.hint2].filter(Boolean);
      var hintsUsed = 0;
      var chosen = null;

      options.forEach(function (opt) {
        on(opt, 'click', function () {
          if (card.classList.contains('is-correct')) return;
          chosen = Number(opt.dataset.value);
          options.forEach(function (o) {
            var onNow = o === opt;
            o.classList.toggle('is-chosen', onNow);
            o.setAttribute('aria-checked', onNow ? 'true' : 'false');
          });
          if (feedback) { feedback.textContent = ''; feedback.removeAttribute('data-state'); }
        });
      });

      on(hintBtn, 'click', function () {
        if (hintsUsed >= hints.length) return;
        if (hintText) hintText.textContent = hints[hintsUsed];
        hintsUsed++;
        hintBtn.textContent = hintsUsed < hints.length ? 'Show another hint' : 'Hints used';
        if (hintsUsed >= hints.length) hintBtn.disabled = true;
      });

      on(checkBtn, 'click', function () {
        if (card.classList.contains('is-correct')) return;
        if (chosen === null) {
          if (feedback) { feedback.textContent = 'Choose an option before checking your answer.'; feedback.dataset.state = 'try-again'; }
          return;
        }
        if (chosen !== Number(card.dataset.answer)) {
          if (feedback) { feedback.textContent = 'Not quite. Revisit the lesson or use a hint, then try another choice.'; feedback.dataset.state = 'try-again'; }
          card.classList.remove('shake');
          void card.offsetWidth;
          card.classList.add('shake');
          return;
        }
        solved[card.dataset.qid || (card.dataset.qid = 'q' + Math.random().toString(36).slice(2))] = true;
        solvedCount = Object.keys(solved).length;
        card.classList.add('is-correct');
        options.forEach(function (o) {
          o.disabled = true;
          if (Number(o.dataset.value) === Number(card.dataset.answer)) o.classList.add('is-right');
        });
        if (checkBtn) checkBtn.disabled = true;
        if (hintBtn) hintBtn.disabled = true;
        if (feedback) { feedback.textContent = 'Correct. ' + (card.dataset.explanation || ''); feedback.dataset.state = 'correct'; }
        updateUI();
        if (solvedCount === total && summary) summary.textContent = 'Quiz complete! You answered every question correctly.';
        var prev = store.quiz[chapter];
        if (!prev || solvedCount > prev.solved) {
          store.quiz[chapter] = { solved: solvedCount, total: total };
          persist();
        }
      });
    });

    on(resetBtn, 'click', function () {
      solved = {};
      solvedCount = 0;
      cards.forEach(function (card) {
        card.classList.remove('is-correct', 'shake');
        $$('.q-option', card).forEach(function (o) {
          o.disabled = false;
          o.classList.remove('is-chosen', 'is-right');
          o.setAttribute('aria-checked', 'false');
        });
        var hintBtn = $('[data-quiz-hint]', card);
        var checkBtn = $('[data-quiz-check]', card);
        var hintText = $('[data-quiz-hint-text]', card);
        var feedback = $('[data-quiz-feedback]', card);
        if (hintBtn) { hintBtn.disabled = false; hintBtn.textContent = 'Hint'; }
        if (checkBtn) checkBtn.disabled = false;
        if (hintText) hintText.textContent = '';
        if (feedback) { feedback.textContent = ''; feedback.removeAttribute('data-state'); }
      });
      if (summary) summary.textContent = '';
      updateUI();
      root.classList.remove('is-complete');
    });

    var previous = store.quiz[chapter];
    if (summary && previous && previous.solved > 0) {
      summary.textContent = previous.solved >= total
        ? 'You scored ' + total + '/' + total + ' before \u2014 replay any time to practise.'
        : 'Your best so far: ' + previous.solved + ' of ' + total + ' correct. Can you beat it?';
    }
    updateUI();
  }

  /* ----------------------------------------------------------------------
     Lesson helpers: TOC + scrollspy, tactic filter, interactive checklists
     ---------------------------------------------------------------------- */
  function initToc() {
    var body = $('.lesson-body');
    var toc = $('[data-toc]');
    if (!body || !toc) return;
    var heads = $$('h3', body);
    if (!heads.length) {
      var card = toc.closest ? toc.closest('.aside-card') : null;
      if (card) card.style.display = 'none';
      return;
    }
    var links = [];
    heads.forEach(function (h, i) {
      var id = h.id || slugify(h.textContent) || ('section-' + (i + 1));
      var base = id, n = 2;
      while (DOC.getElementById(id) && DOC.getElementById(id) !== h) { id = base + '-' + n; n++; }
      h.id = id;
      var a = DOC.createElement('a');
      a.href = '#' + id;
      a.textContent = h.textContent.trim();
      toc.appendChild(a);
      links.push({ a: a, h: h });
    });
    links[0].a.classList.add('is-active');
    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            links.forEach(function (l) { l.a.classList.toggle('is-active', l.h === entry.target); });
          }
        });
      }, { rootMargin: '-100px 0px -65% 0px', threshold: 0 });
      heads.forEach(function (h) { obs.observe(h); });
    }
  }

  function initTacticFilter() {
    var filter = $('[data-tactic-filter]');
    if (!filter) return;
    var buttons = $$('button', filter);
    buttons.forEach(function (btn) {
      on(btn, 'click', function () {
        buttons.forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        var target = btn.dataset.filter;
        $$('.tactics-group').forEach(function (group) {
          group.hidden = !(target === 'all' || group.id === target);
        });
      });
    });
  }

  function initChecklists() {
    $$('.opening-checklist-column li, .exchange-checklist li, .endgame-checklist li').forEach(function (li) {
      if (li.classList.contains('checklist-item')) return;
      li.classList.add('checklist-item');
      var text = DOC.createElement('span');
      text.className = 'checklist-text';
      while (li.firstChild) text.appendChild(li.firstChild);
      li.appendChild(text);
      li.setAttribute('role', 'button');
      li.setAttribute('tabindex', '0');
      li.setAttribute('aria-pressed', 'false');
      function toggle() {
        var checked = li.classList.toggle('is-checked');
        li.setAttribute('aria-pressed', checked ? 'true' : 'false');
      }
      on(li, 'click', toggle);
      on(li, 'keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      });
    });
  }

  /* ----------------------------------------------------------------------
     Lab widgets
     ---------------------------------------------------------------------- */
  var PIECE_INFO = {
    P: { name: 'Pawn', start: 'e2', desc: 'Moves one square forward \u2014 or two from its starting square \u2014 and captures one square diagonally. It can never move backwards.' },
    N: { name: 'Knight', start: 'e4', desc: 'Moves in an L-shape: two squares one way, then one square sideways. The only piece that can jump over others.' },
    B: { name: 'Bishop', start: 'e4', desc: 'Moves any number of squares diagonally. It starts on one colour and stays on that colour for the whole game.' },
    R: { name: 'Rook', start: 'e4', desc: 'Moves any number of squares in straight lines \u2014 along ranks and files. It thrives on open files.' },
    Q: { name: 'Queen', start: 'e4', desc: 'The most powerful piece: any number of squares in a straight line or a diagonal, combining rook and bishop.' },
    K: { name: 'King', start: 'e4', desc: 'Moves one square in any direction and can castle once for safety. Protect it at all costs.' }
  };

  function initPlayground(root) {
    var boardEl = $('[data-board]', root);
    if (!boardEl) return;
    var tabs = $$('[data-piece]', root);
    var titleEl = $('[data-playground-title]', root);
    var descEl = $('[data-playground-desc]', root);
    var statusEl = $('[data-playground-status]', root);
    var resetBtn = $('[data-playground-reset]', root);
    var current = 'N';
    var board = null;

    function setStatus(msg, state) {
      if (!statusEl) return;
      statusEl.textContent = msg;
      if (state) statusEl.dataset.state = state; else statusEl.removeAttribute('data-state');
    }

    function build(code) {
      current = code;
      var info = PIECE_INFO[code];
      tabs.forEach(function (t) {
        var active = t.dataset.piece === code;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      if (titleEl) titleEl.textContent = info.name;
      if (descEl) descEl.textContent = info.desc;

      var fresh = DOC.createElement('div');
      fresh.className = 'chessboard';
      fresh.setAttribute('data-board', '');
      fresh.setAttribute('role', 'grid');
      fresh.setAttribute('aria-label', 'Piece playground board with a white ' + info.name.toLowerCase());
      boardEl.replaceWith(fresh);
      boardEl = fresh;

      board = new BoardView(fresh, {
        fen: fenWithPiece(info.start, code),
        selectable: function (sq, piece) { return colorOf(piece) === 'w'; },
        afterMove: function (made) {
          if (made.promotion) {
            setStatus('Promotion! Your pawn reached the last rank and became a queen. Reset to experiment again.', 'success');
            return;
          }
          board.select(made.to);
          var n = board.legal.length;
          setStatus(info.name + ' on ' + made.to + ' \u2014 ' + n + ' legal move' + (n === 1 ? '' : 's') + ' available. Click a glowing square to move there.', 'default');
        }
      });
      board.select(info.start);
      var count = board.legal.length;
      setStatus(info.name + ' on ' + info.start + ' \u2014 ' + count + ' legal move' + (count === 1 ? '' : 's') + ' lit up. Click a glowing square to move there.', 'default');
    }

    tabs.forEach(function (tab) { on(tab, 'click', function () { build(tab.dataset.piece); }); });
    on(resetBtn, 'click', function () { build(current); });
    build('N');
  }

  function initTimeline(root) {
    var tabs = $$('.timeline-tab', root);
    var panels = $$('.timeline-panel', root);
    if (!tabs.length) return;
    function activate(i) {
      tabs.forEach(function (t, j) {
        t.classList.toggle('is-active', i === j);
        t.setAttribute('aria-selected', i === j ? 'true' : 'false');
        t.tabIndex = i === j ? 0 : -1;
      });
      panels.forEach(function (p, j) { p.classList.toggle('is-active', i === j); p.hidden = i !== j; });
    }
    tabs.forEach(function (tab, i) {
      on(tab, 'click', function () { activate(i); });
      on(tab, 'keydown', function (e) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          var next = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
          tabs[next].focus();
          activate(next);
        }
      });
    });
  }

  var DECODER = {
    piece: { title: 'Piece \u2014 Q', text: 'The capital letter tells you which piece is moving. Q is the queen, K the king, R the rook, B the bishop and N the knight. Pawns have no letter at all.' },
    capture: { title: 'Action \u2014 x', text: 'x means a capture. The moving piece takes whatever is standing on the destination square.' },
    square: { title: 'Destination \u2014 f7', text: 'f7 is the square where the piece lands: file f, rank 7. Files are the columns a\u2013h; ranks are the rows 1\u20138.' },
    check: { title: 'Result \u2014 +', text: '+ means check: the move attacks the enemy king. A hash sign (#) would mean checkmate.' }
  };

  function initDecoder(root) {
    var tokens = $$('.decoder-token', root);
    var title = $('[data-decoder-title]', root);
    var text = $('[data-decoder-text]', root);
    if (!tokens.length) return;
    function pick(key) {
      var d = DECODER[key];
      if (!d) return;
      tokens.forEach(function (t) {
        var active = t.dataset.token === key;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (title) title.textContent = d.title;
      if (text) text.textContent = d.text;
    }
    tokens.forEach(function (t) { on(t, 'click', function () { pick(t.dataset.token); }); });
  }

  function initTrainer(root) {
    var board = $('[data-trainer-board]', root);
    if (!board) return;
    var targetEl = $('[data-trainer-target]', root);
    var feedback = $('[data-trainer-feedback]', root);
    var scoreEl = $('[data-trainer-score]', root);
    var skipBtn = $('[data-trainer-skip]', root);
    var target = null, score = 0, lockTimer = null;

    function newTarget() {
      $$('.coord-sq', board).forEach(function (s) { s.classList.remove('is-good', 'is-bad'); });
      var next;
      do { next = rcToSq(Math.floor(Math.random() * 8), Math.floor(Math.random() * 8)); } while (next === target);
      target = next;
      if (targetEl) targetEl.textContent = target;
      if (feedback) { feedback.textContent = 'Click the square on the grid.'; feedback.removeAttribute('data-state'); }
    }
    function guess(sq, btn) {
      if (!target || lockTimer) return;
      if (sq === target) {
        btn.classList.add('is-good');
        score++;
        if (scoreEl) scoreEl.textContent = score + (score === 1 ? ' found' : ' found');
        var rc = sqToRC(sq);
        if (feedback) {
          feedback.textContent = 'Correct \u2014 ' + sq + ' is file ' + FILES[rc[1]] + ', rank ' + (8 - rc[0]) + '. Next square coming up\u2026';
          feedback.dataset.state = 'correct';
        }
        lockTimer = window.setTimeout(function () { lockTimer = null; newTarget(); }, 1000);
      } else {
        btn.classList.add('is-bad');
        window.setTimeout(function () { btn.classList.remove('is-bad'); }, 550);
        if (feedback) {
          feedback.textContent = 'Not quite \u2014 that square is ' + sq + '. ' + target + ' sits in column ' + target[0] + ' and row ' + target[1] + '.';
          feedback.dataset.state = 'try-again';
        }
      }
    }
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        (function (rr, cc) {
          var sq = rcToSq(rr, cc);
          var b = DOC.createElement('button');
          b.type = 'button';
          b.className = 'coord-sq ' + ((rr + cc) % 2 === 0 ? 'light' : 'dark');
          b.dataset.sq = sq;
          b.setAttribute('aria-label', 'Square ' + sq);
          on(b, 'click', function () { guess(sq, b); });
          board.appendChild(b);
        })(r, c);
      }
    }
    on(skipBtn, 'click', function () {
      if (lockTimer) { window.clearTimeout(lockTimer); lockTimer = null; }
      newTarget();
    });
    newTarget();
  }

  function initExplorer(root) {
    var boardEl = $('[data-board]', root);
    if (!boardEl) return;
    var listEl = $('[data-move-list]', root);
    var commentEl = $('[data-opening-comment]', root);
    var prevBtn = $('[data-opening-prev]', root);
    var nextBtn = $('[data-opening-next]', root);
    var playBtn = $('[data-opening-play]', root);
    var resetBtn = $('[data-opening-reset]', root);
    var MOVES = [
      { san: 'e4', from: 'e2', to: 'e4', note: '1. e4 \u2014 White claims space in the centre and opens lines for the bishop and queen.' },
      { san: 'e5', from: 'e7', to: 'e5', note: '1\u2026 e5 \u2014 Black mirrors the idea, fighting for the central squares.' },
      { san: 'Nf3', from: 'g1', to: 'f3', note: '2. Nf3 \u2014 A knight develops toward the centre and attacks the pawn on e5.' },
      { san: 'Nc6', from: 'b8', to: 'c6', note: '2\u2026 Nc6 \u2014 Black defends e5 while developing a piece.' },
      { san: 'Bc4', from: 'f1', to: 'c4', note: '3. Bc4 \u2014 The Italian Game: the bishop aims at f7, Black\u2019s softest square.' },
      { san: 'Bc5', from: 'f8', to: 'c5', note: '3\u2026 Bc5 \u2014 Black mirrors, developing a bishop and eyeing f2.' },
      { san: 'O-O', from: 'e1', to: 'g1', note: '4. O-O \u2014 King safety first: White castles, tucking the king away and activating the rook.' },
      { san: 'Nf6', from: 'g8', to: 'f6', note: '4\u2026 Nf6 \u2014 Black develops a knight and tests the pawn on e4.' }
    ];
    var START_NOTE = 'Starting position \u2014 White is ready to claim the centre. Use Next or Auto-play to follow the Italian Game.';
    var board = new BoardView(boardEl, { fen: START_FEN, interactive: false });
    var items = [];
    var idx = 0, timer = null;

    function addItem(label, n) {
      var li = DOC.createElement('li');
      var b = DOC.createElement('button');
      b.type = 'button';
      b.textContent = label;
      on(b, 'click', function () { stop(); go(n); });
      li.appendChild(b);
      listEl.appendChild(li);
      items.push(b);
    }
    if (listEl) {
      addItem('Start', 0);
      MOVES.forEach(function (m, i) { addItem(m.san, i + 1); });
    }

    function go(n) {
      idx = Math.max(0, Math.min(MOVES.length, n));
      var test = new Chess(START_FEN);
      for (var i = 0; i < idx; i++) test.makeMove({ from: MOVES[i].from, to: MOVES[i].to }, { skipSan: true });
      board.setPosition(test.fen());
      if (idx > 0) board.setLastMove(MOVES[idx - 1].from, MOVES[idx - 1].to);
      items.forEach(function (b, i) {
        b.classList.toggle('is-current', i === idx);
        b.classList.toggle('is-future', i > idx);
        if (i === idx) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      });
      if (commentEl) commentEl.textContent = idx === 0 ? START_NOTE : MOVES[idx - 1].note;
      if (prevBtn) prevBtn.disabled = idx === 0;
      if (nextBtn) nextBtn.disabled = idx >= MOVES.length;
    }
    function stop() {
      if (timer) { window.clearInterval(timer); timer = null; }
      if (playBtn) { playBtn.textContent = 'Auto-play'; playBtn.setAttribute('aria-pressed', 'false'); }
    }
    function play() {
      if (timer) { stop(); return; }
      if (idx >= MOVES.length) go(0);
      if (playBtn) { playBtn.textContent = 'Pause'; playBtn.setAttribute('aria-pressed', 'true'); }
      timer = window.setInterval(function () {
        if (idx >= MOVES.length) { stop(); return; }
        go(idx + 1);
        if (idx >= MOVES.length) stop();
      }, 1250);
    }
    on(prevBtn, 'click', function () { stop(); go(idx - 1); });
    on(nextBtn, 'click', function () { stop(); go(idx + 1); });
    on(playBtn, 'click', play);
    on(resetBtn, 'click', function () { stop(); go(0); });
    go(0);
  }

  function initJudgment(root) {
    var items = $$('[data-judgment]', root);
    if (!items.length) return;
    var scoreEl = $('[data-judgment-score]', root);
    var solved = {};
    function update() {
      if (scoreEl) scoreEl.textContent = Object.keys(solved).length + ' / ' + items.length + ' correct';
    }
    items.forEach(function (item, index) {
      var fb = $('[data-judgment-feedback]', item);
      var buttons = $$('[data-choice]', item);
      buttons.forEach(function (btn) {
        on(btn, 'click', function () {
          if (solved[index]) return;
          var choice = Number(btn.dataset.choice), answer = Number(item.dataset.answer);
          buttons.forEach(function (b) { b.classList.remove('is-picked', 'is-wrong', 'is-right'); });
          if (choice === answer) {
            solved[index] = true;
            item.classList.add('is-correct');
            btn.classList.add('is-right');
            buttons.forEach(function (b) { b.disabled = true; });
            if (fb) { fb.textContent = 'Correct. ' + (item.dataset.explanation || ''); fb.dataset.state = 'correct'; }
            update();
          } else {
            btn.classList.add('is-wrong');
            if (fb) { fb.textContent = 'Not quite \u2014 think about what the position or the trade really changes, then try again.'; fb.dataset.state = 'try-again'; }
          }
        });
      });
    });
    update();
  }

  /* ----------------------------------------------------------------------
     Boot
     ---------------------------------------------------------------------- */
  function init() {
    initTheme();
    initMenu();
    initScrollFx();
    initReveal();
    initMisc();

    // remember which chapter was visited (for "In progress" status on the home map)
    if (DOC.body.dataset.page === 'chapter' && DOC.body.dataset.chapter) {
      var ch = DOC.body.dataset.chapter;
      if (!store.visited[ch]) { store.visited[ch] = true; persist(); }
    }
    applyProgressUI();

    $$('[data-complete-toggle]').forEach(function (btn) {
      on(btn, 'click', function () {
        var ch = btn.dataset.chapter;
        if (store.completed[ch]) delete store.completed[ch]; else store.completed[ch] = true;
        persist();
      });
    });
    on($('[data-reset-progress]'), 'click', function () {
      if (!window.confirm('Reset your saved progress (completed chapters, quiz scores and solved boards)?')) return;
      store = { completed: {}, visited: {}, quiz: {}, puzzle: {} };
      $$('[data-quiz-summary]').forEach(function (el) { el.textContent = ''; });
      persist();
    });

    $$('[data-quiz]').forEach(initQuiz);
    $$('[data-puzzle]').forEach(initPuzzle);
    $$('[data-playground]').forEach(initPlayground);
    $$('[data-opening-explorer]').forEach(initExplorer);
    $$('[data-timeline]').forEach(initTimeline);
    $$('[data-decoder]').forEach(initDecoder);
    $$('[data-square-trainer]').forEach(initTrainer);
    $$('[data-judgment-widget]').forEach(initJudgment);

    initToc();
    initTacticFilter();
    initChecklists();
  }

  if (DOC.readyState === 'loading') DOC.addEventListener('DOMContentLoaded', init);
  else init();

  // Small public surface for debugging in the console.
  window.ChessOPedia = { Chess: Chess, BoardView: BoardView, store: function () { return store; } };
})();
